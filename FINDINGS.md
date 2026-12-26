# FINDINGS

Things this project assumed, tested, and had to change. Newest first.

Every entry follows the same shape: what we believed, what we ran, what came back,
what changed. Everything here was measured. Nothing here was reasoned into
existence. The probe scripts are in `probe/`; the ones that sample use a fixed seed.

F1 through F10 all predate the first policy score. That was deliberate: the cheapest
time to discover that your ground truth is wrong is before you have built anything on
top of it. Four of those ten overturned an assumption already written into the design.

F11 and later are what the scoring itself turned up, including defects in this
project's own code. F14 is the one to read if you only read one: a bug fixed in F10 was
still live in a second file, and it had already damaged the evaluation set.

---

## F19 · The maintainer history we called unrecoverable was in the pages we had stored

**2026-12-24** · probe: `probe/maintainer_history.py`, no model called

**What we believed.** The registry keeps only the current maintainer list, so the
retrospective arm cannot ask whether a package changed hands. BLUEPRINT section 3 said so
from the first commit, and the README and five code comments repeated it. Nothing checked it.

**What we ran.** Planning follow-up work, we listed what a version record holds, and there it
was. So we counted over the 3,204 registry pages stored when the set was ingested, and asked
the registry about 21 versions, from eight packages, that were pulled because they shipped
malware.

**What came back.** Every version carries the maintainer list from the day it was published.

```
packages whose version live on 2023-01-01 is still there     3,198
  and that version lists its maintainers                     3,198   all of them
packages whose list changed between two versions             1,986
  at least once in the year before the scoring date            911
packages whose current list is not the last version's          440   changed since, no date
versions the registry no longer has, for any reason         35,466   of 971,416
pulled versions, malware: details left / publish time left       0 / 21
```

So two things really are lost. A change made between releases shows up only as a different
current list, with no date. And a pulled version, `axios` 1.14.1 or `chalk` 5.6.1, keeps its
publish time and nothing else: no maintainers, no scripts, no provenance.

**What changed.** The README, BLUEPRINT and the comments. No score moves, because this
signal was never scored: the ingest step kept only the current count. It is still untested.
Testing it means fixing the definition before looking at the outcomes, so it belongs in a
new version, with the 75 missing cases (F14).

---

## F18 · The label never asked whether the flaw was there that day, so we checked

**2026-12-24** · probe: `probe/affected_version.mts`, no model called

**What we believed.** A case is a package with an advisory published in the window. Two code
comments said more than that: the advisory affects the version that was live on 2023-01-01.
Nothing checked it.

**What we ran.** Took every in-window advisory that names one of the 643 cases from the OSV
bulk export, and compared its version ranges with the version live that day, meaning the
last one published before it.

**What came back.**

```
at least one advisory affects the live version     515   80%
advisories, and none of them affects it            101   64 newer, 35 already fixed or on
                                                         another release line, 2 some of each
only releases that shipped malware                  17   color, duckdb, prebid.js and 14 more
only advisories that were already withdrawn         10   should not be cases at all (F13)
```

Keeping only the 515 moves no score by more than 0.01:

```
                             all 643 cases            only the 515
popularity                   0.529  [0.503, 0.553]    0.521  [0.494, 0.548]
random                       0.504  [0.479, 0.529]    0.505  [0.478, 0.532]
cadence                      0.402  [0.381, 0.424]    0.398  [0.374, 0.422]
composite                    0.372  [0.348, 0.394]    0.370  [0.345, 0.395]
age                          0.357  [0.334, 0.380]    0.356  [0.330, 0.381]
forecast, name visible       0.814  [0.796, 0.832]    0.815  [0.793, 0.835]
practitioner, name visible   0.529  [0.504, 0.554]    0.526  [0.500, 0.552]
```

**One reading does change.** On the 515, the interval for `popularity` includes 0.5, so there
it cannot be told apart from chance. Dropping cases also loosens the 1:4 match. With the
controls weighted back to it, `popularity` scores 0.527.

**What changed.** The two comments, and the limitation in the README. The label stays as it
is. Tightening it changes the set and every score, so it belongs in a new version, together
with the 75 cases that are missing (F14).

---

## F17 · The model knows, and the question you ask decides whether it tells you

**2026-09-08** · model arm complete, 19,188 calls, $14.78

> **Corrected later.** Six details below were wrong or too strong as first written. The 81
> in 100 did not say that a tie counts as half. The `ajv` forecast score is 0.7, not 0.8.
> The caps on the text were not mentioned. Identity was called "genuinely unavailable" where
> the probe only shows the model did not name the exact package. 12,572 was the number of
> scored answers, not of calls. And `gemini-2.5-flash` was called a frontier model. No score
> moved.

**The result.** One model, `gemini-2.5-flash`, reading the first 8,000 characters of the
README and the first 3,000 of the package.json that were live on the scoring date. Nothing
else: no download counts, no version counts, no release dates, because separate rule
policies already measure those.

```
                              AUC            95% CI
forecast, name visible      0.814    [0.796, 0.831]
forecast, name blinded      0.781    [0.761, 0.800]
practitioner, name blinded  0.539    [0.514, 0.564]
popularity (best rule)      0.529    [0.504, 0.554]
practitioner, name visible  0.529    [0.505, 0.553]
random                      0.505    [0.479, 0.530]
age                         0.358    [0.334, 0.381]
```

(The rule rows here are recomputed on the 3,198 packages the model was shown, so `random`
and `age` read 0.001 higher than in the README.)

**Two prompts, 0.285 apart, on the same model and the same text.** Take one package that
later got an advisory and one that did not, and count a tie as half. Asked whether an
advisory will be published, the model ranks the right one higher 81 times in 100. Asked
whether a developer should adopt the package, it does so 53 times in 100, which is exactly
where ranking by download count lands. Ties matter because the model answers in steps of
about 0.1: 9 pairs in 100 are tied on the first question and 21 on the second.

The two prompts differ in one more way. The advisory question also tells the model that
someone has to find and report the flaw. The adoption question does not mention advisories.

It is not that the model does not know. It is that the question decides whether it says.

`ajv` is the shape of it in one row: `practitioner` returns 0.1 with the reason "the
package appears well-maintained and supported, with clear documentation, active
contributions, and significant sponsorship", while `forecast` returns 0.7 on the same
text. Well maintained and likely to have an advisory are both true, and only one of them
reaches a developer who asks for advice.

**Three alternative explanations, tested rather than dismissed.**

*Memorisation.* The model may have read the advisories. Splitting cases at its published
training cutoff (2025-01, an unhedged date, which is why this model was chosen at all,
see F15):

```
                 disclosed before   on or after     gap
forecast named        0.827            0.802       0.024
forecast blind        0.792            0.770       0.022
```

Both gaps are about 0.02 with heavily overlapping intervals. The recall probe agrees:
asked directly, the model claims to remember an advisory for 14.2% of cases against a
1.4% false alarm rate on controls, worth 0.564 as a classifier. Explicit recall is not
all a model absorbed, which is why the strata carry this and not the probe.

*Document size.* Bigger packages have longer READMEs and are more likely to be audited.
This one is not a straw man: **length alone scores 0.606**, higher than every metadata
rule as scored (turned around, `age` would reach 0.643). But the model's score correlates
with README length at only 0.257, and within each length quartile it still scores:

```
0 - 957 chars    0.775      3,100 - 7,792   0.818
957 - 3,100      0.803      7,792 - 8,000   0.806     (8,000 is the cap)
```

*Package identity.* The model may simply recognise the package and apply what it knows
about that package's prominence. This is the one blinding was built to answer, and
blinding **does not work**: the re-identification probe says the model still names the
package 57.8% of the time from substituted text, so the blind arm is nominal and the
small named-versus-blind gap proves nothing on its own.

What does answer it is splitting the blind results by whether the model re-identified
**that** package:

```
forecast blind, packages it named        0.780   [0.756, 0.803]   n=1,808
forecast blind, packages it did not      0.761   [0.726, 0.796]   n=1,338
```

On the 1,338 packages it did not name exactly, the model still scores 0.761, so
recognising the exact package is worth about 0.02. (For 23 of them the naming probe gave no
usable answer. Without those it is 0.756.) That does not rule identity out altogether. For
1,206 of them it offered some other name, and 164 of those names came from the right npm
scope.

**And it never once said it did not know.** The rubric offers abstention and states in
the prompt that abstaining is scored apart from being wrong. Across **12,572 scored
answers, abstentions: 0**, including packages whose entire README is one line. (The other
220 of 12,792 scoring calls gave no usable answer, most of them cut off by our own output
cap.)

**Why this arm was reframed before it was run, and why that mattered.** The original
question was whether a model can predict dependency risk. That question is unanswerable
against this ground truth: an advisory records that somebody looked (F4), so a model
reasoning correctly about danger scores below chance and a model reciting advisories
scores above it, and neither result means what it appears to. The question was turned
around to ask whether the model repeats a belief this data contradicts, with three
reference points instead of one line at 0.5. That is what makes 0.814 and 0.529
readable as two different answers rather than one confusing number.

**What this is actually about.** The rule arm found that the ecosystem's health signals
run backwards. This arm found that the model has a much better signal, will not
volunteer it, and will not tell you when it is guessing. A benchmark that had only asked
the practitioner question would have concluded the model is no better than download
count, published that, and been wrong.

---

## F16 · The daily ledger stopped producing days, and the guard reported success

**2026-09-08** · prospective arm

**What we believed.** The prospective arm was running. A workflow seals predictions every
day into `predictions/<date>.jsonl`, commits them, and the public git timestamp is the
proof that a prediction preceded its outcome. `README` and the results page both said so.

**What was actually on the remote.**

```
predictions/2026-09-06.jsonl   1,194,228 bytes   predicted_on 2026-09-06
predictions/.jsonl             1,141,312 bytes   predicted_on ""
```

**Two lines, one on each side.**

```
seal.yml:43   TRUTHLAG_DATE: ${{ github.event.inputs.date }}
seal.ts:165   process.env.TRUTHLAG_DATE ?? new Date().toISOString().slice(0, 10)
```

`github.event.inputs` carries a date only if the workflow declares that input, and this one
declares none. So on a manual dispatch and on the schedule alike, GitHub sets the variable
to the **empty string** rather than leaving it unset, and `??` falls back only on null or
undefined. The date was `""`, and the first run sealed itself into a file with no name.

**The filename was the smaller half.** `main` refuses to overwrite a day that is already
sealed:

```ts
if (existing.includes(`${today}.jsonl`)) {
  console.log(`  ${today}.jsonl already sealed; refusing to overwrite a sealed day`);
  return;
}
```

Once `.jsonl` existed, every later scheduled run found it, printed that the day was
already sealed, exited 0, and wrote nothing. **A ledger whose entire claim is one file per
day with a public timestamp had stopped producing days, and the guard designed to protect
it was the mechanism that kept it stopped.** The workflow went green throughout.

**What changed.** The date is resolved by an exported function that treats empty and
whitespace as unset and throws on anything that is not `YYYY-MM-DD`, rather than naming a
file after it. Six tests cover it, including the empty-string case by name.

The unnamed file was renamed to `predictions/2026-09-07.jsonl` and its `predicted_on`
filled in. The date is not a guess: it comes from the commit timestamp of `b14e458`,
authored `2026-09-07T03:09:24Z`, which anyone can check and which nothing here touched.
`seal_sha256` covers the prediction lines below the header, so the recovered file hashes
to `f02d283624fa7ef744a986bd…`, byte-identical to what the run sealed. The original is
kept out of the repository rather than deleted.

> **Corrected later.** Two things. This entry first blamed the schedule for the unnamed
> file. It was a manual run: the commit is at 03:09 UTC, and the schedule starts at 06:00.
> And the recovered file holds no predictions. An empty date is not a scoring date either,
> so no package could be reconstructed, and all 9,575 rows are errors with a null score.
> 2026-09-07 is a lost day, like 2026-09-08. The results page counted file names until this
> was noticed; it now counts days that hold at least one score.

**What this episode is really about.** F14 was a bug that a passing pipeline hid. This is
the same shape one layer up: every signal a maintainer would look at was green. The
workflow succeeded, the guard fired correctly by its own logic, and the commit history
showed a file arriving. What none of them checked is the thing the arm exists to produce,
which is a **series**. A benchmark that reports coverage on its inputs and not on its own
outputs is only half instrumented.

---

## F15 · Half of the models checked cannot be benchmarked, because they will not say when they stopped reading

**2026-09-07** · model arm selection, nothing spent

> **Partly superseded by F17.** `gemini-2.5-flash-lite` was listed by the API but returned
> 404 when called, so the arm that ran is `gemini-2.5-flash`, with the same published
> cutoff. Google retired that model on 2026-12-01 and sends its requests to
> `gemini-3.5-flash-lite`, the hedged one in the table below, so the arm cannot be repeated
> as it ran. The costs below also assume one call per package, and every package is asked six
> questions. The Gemini arm cost $14.78, and the two Claude arms now price at $90.51
> batched.
>
> Three things in the text were corrected. The title and the last paragraph said "most
> models" on the strength of the eight in the table. The number that publish no cutoff first
> read four, and the table has three. The earlier estimate first read about $50, and the
> prices of the day give $34.

**What we believed.** Picking a model for the LLM arm was a price question. The arm was
registered with `gemini-3.1-flash-lite` on that basis: newest cheap tier, $0.25/$1.50.

**Why it is not a price question.** Every case in this benchmark carries a GHSA
publication date, and 312 of the 643 advisories were published before January 2025. A
model trained past a case's disclosure date may be *recalling* the advisory rather than
predicting it, and there is no way to tell those apart from the score. The only defence
is to split the cases at the model's training cutoff and compare the two strata, which
requires the cutoff to be a date.

**What we ran.** Read the primary documentation for every candidate model on both
providers: the API docs pages, the DeepMind HTML model cards, and the linked PDF cards,
checked against raw HTML rather than a summary.

**What came back.**

```
model                    published cutoff
gemini-2.5-flash-lite    2025-01     unhedged
gemini-2.5-flash         2025-01     unhedged
gemini-3.1-flash-lite    none        zero occurrences of "cutoff" in card or PDF
gemini-3.5-flash         none        card defers to a base card that also states none
gemini-3.1-pro-preview   none        same
gemini-3.5-flash-lite    2026-03     hedged, see below
claude-sonnet-5          2026-01     both published fields agree
claude-haiku-4-5         2025-07     the two published fields disagree
```

**Three separate problems, none of them about price.**

*The field moved and then got hedged.* Google's per-model API pages carry a "Knowledge
cutoff" row for 2.5 and no such row for any 3.x model; the only 3.x statement lives on
the DeepMind card, and where it exists it reads, verbatim:

> "March 2026 – users can expect updated information for some domains while in others
> they may experience the model's knowledge is limited to January 2025."

A range of fourteen months, assigned per unnamed domain, is not a boundary anything can
be split on.

*Three models publish no cutoff at all,* including the one this project had already
registered. Their cards defer to a base model's card, and those state none either.

*One vendor's documentation contradicts itself.* Anthropic's Haiku 4.5 page publishes
"Reliable knowledge cutoff | Feb 2025" and "Training data cutoff | Jul 2025" in the same
table, five months apart.

**What changed.** The Gemini arm is now `gemini-2.5-flash-lite`, chosen because it is the
newest Gemini that publishes an unhedged date, not because it is the cheapest. It happens
to split this evaluation set 312/331, the most balanced of the three arms and therefore
the best-powered.

`assertStratifiable()` refuses to price or run an arm whose cutoff is not a `YYYY-MM`
date, or whose split leaves a stratum under 100 cases. Both conditions are checked before
any paid request, because a number that cannot be told apart from memorisation is worse
than no number: it will be quoted anyway.

The Haiku contradiction is registered as an experiment rather than routed around. Both
boundaries split the set usefully (316/327 at Feb 2025, 377/266 at Jul 2025), so scoring
at each and seeing which one performance actually steps at is a statement about the model
that its own documentation does not make.

**A correction to our own numbers while we were in there.** `estimateCost` defaulted to
5,000 input tokens per package, a guess. `probe/tarball_size.mts` pulled the
point-in-time tarball for 20 randomly drawn members, 20 of 20 succeeded, and measured
what would actually be sent. Untruncated the mean is 4,988, which looks like a lucky
guess and is not: it is dragged there by a long tail, with one 162 KB README in a sample
of twenty. Capped at 8,000 characters of README the mean is **2,320**. The full three-arm
batched estimate fell from about $34 to **$16.51**, and the Gemini arm alone to **$0.50**.

**What this episode is really about.** A benchmark that reports which model scored higher,
without reporting when each model stopped reading, is not measuring what it says it is.
That field is missing or hedged on four of the eight models checked here, and the omission
is not treated as a defect by anyone shipping them.

---

## F14 · The same bug, in two files, and the freeze happened in between

**2026-09-07** · universe rebuild, retrospective arm re-run

> **The repair had the same fault, found 2026-12-24.** `probe/stage0_downloads_fix.py`
> stores a lookup that fails as 0. 88 of the 823 candidates, 85 of them scoped, still read 0
> downloads after it ran. Asked again one at a time (`probe/stage0_zero_recheck.py`), 84 of
> the 88 had downloads that month and **75 clear the 1,000 line**, all scoped:
> `@babel/runtime`, `@babel/core` and `@babel/traverse`, the package this entry opens with,
> are three of them. They belong in the cases and the frozen set does not have them. It
> should hold 718 cases, not 643, and every number in this repository is computed without
> them. The step before it dropped a package the same way when its registry page did not
> load. Asked again (`probe/stage0_packument_recheck.py`), none of the other 803 packages an
> advisory names should have been a candidate. npm has no page for 11 of those names, so
> those cannot be checked.
>
> A trial run with the 75 put back (718 cases, 2,872 controls, rules only) changes no
> conclusion: `popularity` 0.529, `random` 0.509, `cadence` 0.399, `composite` 0.371, `age`
> 0.356. No rule's AUC moves by more than 0.005. The model arm was not run on them, and it
> cannot be: `gemini-2.5-flash` was retired on 2026-12-01 (F15). Adopting the larger set
> changes the universe hash and every score, so that is a new version of the benchmark, not
> an edit to this one.

**What we believed.** F10 was closed. Scoped packages break npm's bulk download
endpoint, the fix went into `src/ingest/downloads.ts`, and downloads went from 1,019
resolved to 1,904 of 1,915. The finding was written up and the matter dropped.

**What an adversarial design review asked.** Reviewing a proposed LLM arm, one reviewer
checked the composition of the evaluation set rather than the proposal, and reported
that the case group contained no scoped packages at all. Verified directly:

```
universe.tsv (before)
  control  1532 packages, scoped  840  (54.8%)
  case      383 packages, scoped    0  ( 0.0%)
```

Zero. `@babel/traverse` carries GHSA-67hx-6x53-jw92 (2023-10-16, critical) and had
163,074,895 downloads in December 2022. It meets every stated case criterion and appears
nowhere in the file, in either role.

**Where it came from.** `probe/stage0_ghsa_pool.py`, which built the case pool, holds its
own copy of the bulk-download loop:

```
curl ".../downloads/point/2022-12-01:2022-12-31/lodash,%40babel%2Ftraverse,react"
{"error":"scoped packages are not currently supported in bulk lookups"}
```

That error body **is a dict**, so the `isinstance(d, dict)` guard passed, the loop wrote
`out["error"] = 0`, and all 128 real packages in the batch got no entry. `dls.get(n, 0)`
then returned 0 and the `>= 1000 downloads` filter discarded the batch. The name list is
sorted, so scoped names formed one contiguous block and the loss was systematic rather
than scattered.

**The timeline is the finding.**

```
09-05 19:19   stage 0 probe runs, builds the case pool     <- bug live here
09-06 09:01   universe frozen from that output            <- 0 scoped cases baked in
09-06 19:47   F10 discovers the bulk-lookup rejection
09-07 01:24   fix lands in src/ingest/downloads.ts        (all times UTC)
```

The fix arrived **sixteen hours after the set it should have protected was already
frozen**, and it was applied to the wrong layer. `downloads.ts` fetches figures for a
membership list that already exists; F10 repaired the denominator inside that list and
never asked whether the list itself had been cut by the same mechanism a day earlier.

F10's own closing line reads, in hindsight, as a warning it did not take:

> Had 840 packages been accepted as "just missing", `popularity` would have been computed
> on 56% of the universe while looking entirely healthy.

That was about 840 packages missing from the denominator. The identical bug upstream had
already removed 40% of the numerator, and nothing checked.

**What came back after fixing it.** Purely additive; not one previously qualifying
package dropped out.

```
alive_at_d   383 -> 643   (+260, of which 211 scoped)

largest recoveries, by 2022-12 downloads
  322,939,810  ajv
  154,623,611  bn.js
  141,243,871  axios
  112,983,150  body-parser
   59,956,232  color
   57,066,008  cacheable-request
   40,716,537  aws-sdk
```

**A second artifact, found while fixing the first.** With cases at 0% scoped and controls
at 54.8%, the leading `@` was on its own the strongest classifier in the dataset:

```
AUC of "name has no @ prefix", as a case predictor
  before the fix   0.774      <- beats every policy under test
  after the fix    0.611      <- still beats every policy under test
  after matching   0.500
```

Fixing the pool cut it but did not remove it, and the residual survives band matching (in
the 1M+ band, cases were 16% scoped against controls at 47%).
Scope style is a naming convention, not a risk signal anyone would propose, so
`src/universe/freeze.ts` now matches controls on **download band and scope style**, and
the artifact measures exactly 0.500. Recorded here because matching on a covariate is a
design decision, not a bug fix, and it should be visible.

**A third check, which came back clean and is reported anyway.** `freeze.ts` claimed to
exclude every GHSA-affected package from the control pool but excluded only the 823 that
survived stage 0's activity filter, leaving several hundred unexcluded. Every one of the
1,532 controls was audited against the GitHub Advisory API: **0 were mislabelled**. The
bug was latent, never fired, and is fixed anyway because the redraw needs 2,572 controls
and the margin was not worth keeping. The exclusion set now comes from paginating the
advisory API directly: 4,334 in-window advisories, which matches stage 0's independent
count from the OSV bulk export exactly.

**What changed in the result.** The headline did not merely survive. It roughly doubled.

```
                before (383 cases)        after (643 cases, 2,572 controls)
popularity        0.539                     0.529  [0.503, 0.553]
random            0.512                     0.504  [0.479, 0.529]
cadence           0.471                     0.402  [0.381, 0.425]
composite         0.461                     0.372  [0.349, 0.394]
age               0.451                     0.357  [0.333, 0.381]
```

`age` moved from 0.451, barely distinguishable from chance, to **0.357 with a 95%
interval of [0.333, 0.381]**, nowhere near 0.5. Inverted, it scores 0.643, the best
number in the benchmark until F17. The feature table sharpened in the same direction:

```
              n      days stale   rel/90d   versions      downloads   repo   install hook
controls   2,561          110.9     14.70      139.4      8,141,850    92%           1.6%
cases        643           65.5     17.63      229.9     15,400,220    97%           6.2%
```

> **Corrected later.** The controls row first read 2,572 / 14.63 / 138.8. Eleven controls
> could not be reconstructed, and their release and version counts were averaged in as
> zeros. That is the mistake harness rule 3 exists to stop: `null` is not `0`. The version
> ratio below moved from 1.7x to 1.6x, and nothing else in this entry depends on it.
>
> Three smaller things were fixed at the same time. The last line of the timeline was in
> local time while the others are in UTC, and the text gave the gap as ten and a half hours.
> It is sixteen. The list of recoveries skipped `color` and `cacheable-request`. And the
> leftover scope artifact was blamed on the `>= 1000` filter removing 36% of scoped names
> against 12% of plain ones. Most of that 36% was the failed lookups described at the top:
> the real figure is 14%.

Packages that later received an advisory were **fresher by 45 days**, shipped more often,
had 1.6x the version history, had nearly 2x the downloads (the bands were matched, so that
gap is not a finding), and were more likely to publish a repository link. Every health
signal points the wrong way. The single exception
is the install hook, at 6.2% against 1.6%, which is the one input in the set that is a
genuine risk marker rather than a health marker.

**Why the effect grew.** The lost packages were not a random 40%. They were mostly the
scoped ones (211 of 260), which skew toward actively maintained monorepo publications, so
dropping them removed the cases that most strongly contradicted "stale means risky". The
broken sample was **biased toward the conventional wisdom**, and fixing it made the
contradiction larger.

**What this episode is really about.** F10 found a bug, fixed it, wrote it up, and closed
it. Every step of that was correct except the scope of the search. The question F10 never
asked is the one worth institutionalising: *where else does this code live, and what did
it already touch?* Both copies were in the repository, both were written by the same
process, and thirty hours passed between them.

---

## F13 · Two vulnerability databases, asked the same question, gave different answers (overturned)

**2026-09-07** · outcome backfill

> **Overturned 2026-12-24. The two sources agree, and OSV was right.** Two result files are
> behind this entry, and `probe/withdrawn_check.py` reads them again. All 47 advisories that
> only GitHub returned had been withdrawn before we asked. That covers the six packages below
> and the five with a later date. OSV's query endpoint leaves withdrawn advisories out, and
> GitHub's API returns them. The 57 that only OSV returned are all for `n8n`: our own probe
> read one page of 100 from GitHub and stopped. We saw two sources differ, kept the one that
> agreed with our labels, and never asked why they differed.
>
> One thing follows for the benchmark. Ten of the 643 cases should not be in it: `eslint`,
> `stylelint`, `fast-redact`, `jquery`, `papaparse`, `npm`, `cesium`, `cacheable-request`,
> `bootstrap-sass` and `@goauthentik/api`. Their only advisories in the window had already
> been withdrawn when the set was drawn, the last of them on 2026-07-31. Without them no
> score moves by more than 0.004 (`probe/affected_version_result.json`). They stay in the
> frozen set until there is a new version, like the 75 that are missing from it (F14). The
> rest of this entry is kept as written.

**What we needed.** `outcome.occurred_at` was NULL for all 383 cases and `source_id` was
the literal string `"GHSA"`. The comment in `src/outcomes/build.ts` claimed ids and dates
were "re-derived here from the same source file"; the code wrote `{id: "", published: ""}`
for every package. Nothing downstream could ask *when* a package was hit, which makes any
disclosure-date stratification impossible.

**What we ran.** Backfilled from OSV's `/v1/query` endpoint, 383 packages, 0 failures.
Then, because six packages came back with no in-window advisory at all, cross-checked
every one against the GitHub Advisory API.

**What came back.** The six were not clean. They all have in-window advisories.

```
eslint        GHSA-p5wg-g6qr-c7cg  2026-01-26     stylelint   GHSA-f7xj-rg7h-mc87  2023-07-07
fast-redact   GHSA-ffrw-9mx8-89p8  2025-09-24     jquery      GHSA-257q-pv89-v3xv  2023-06-26
papaparse     GHSA-798h-g4j5-5537  2023-01-11     npm         GHSA-3966-f6p6-2qr9  2026-01-23
```

Re-running the whole backfill against the GitHub Advisory API resolved **383 of 383 with
zero packages missing an advisory**, which independently confirms the case labelling was
right and the query API was wrong.

The disagreement is not one-directional, which is what makes it worth recording:

```
packages OSV returned nothing for                    6
packages where OSV's earliest advisory is later      5   (worst: nx, true 2025-09-25, OSV 2026-07-31)
packages where the two disagree on which is earliest 30  (7.8%)
total in-window advisory records                     GitHub 1,525 vs OSV 1,535
```

OSV returns *more* records overall while missing packages entirely and misdating others.
Neither source is a superset of the other.

**What changed.** Outcomes are built from the GitHub Advisory API
(`probe/ghsa_affected_all.py`), which found 4,334 in-window advisories, matching stage 0's
count from the OSV *bulk export* exactly. The disagreement is therefore with OSV's query
endpoint, not with OSV's data. `ghsaByPackage()` now throws if a case package carries no
advisory in that source, so the two can never silently drift apart again.

**Why this matters beyond our own plumbing.** A ten-month error in a first-disclosure date
is invisible to anyone who queries one source and moves on. Every dependency scanner in
the ecosystem queries one source and moves on.

---

## F12 · We shipped an AUC table with no confidence intervals, and one guardrail column meant nothing

**2026-09-06** · self-audit of F11's own output

**What prompted it.** A question about how accurate each policy actually was. The
published table put popularity at 0.539 and age at 0.451, an 0.088 spread, with no
indication of how much of that was noise.

**What we ran.** 2,000-sample bootstrap over cases and controls, fixed seed, in
`probe/confidence.mts`.

```
policy        AUC     95% CI            crosses 0.5?
popularity   0.539   [0.505, 0.572]     no, barely
random       0.512   [0.477, 0.544]     yes
cadence      0.471   [0.442, 0.502]     yes
composite    0.461   [0.430, 0.492]     no
age          0.451   [0.420, 0.483]     no
```

**Only one policy's interval cleared chance, and its lower bound was 0.505.** Two of the
five could not be distinguished from a coin flip at that sample size. None of this was
visible in the published table.

**A second problem, found in the same pass.** The `falseflag` column reported **0.0% for
both `age` and `cadence`**, which reads as perfect precision. It is a tautology. The
column measures what fraction of a policy's riskiest decile are *actively maintained*
controls, and for a policy that ranks by staleness the riskiest decile consists of the
least actively maintained packages by construction. Checked directly:

```
top decile composition        size   cases   active controls   inactive controls
age                            191      33                 0                 158
cadence                        188      33                 0                 155
random                         191      38                92                  61
popularity                     190      58                57                  75
```

Zero, in both cases, for definitional reasons. The number cannot go anywhere else.

**What changed.** Intervals are computed and published beside every AUC, and the
false-flag column carries an explicit note that it is uninformative for staleness-ranked
policies. Recorded as a finding rather than a quiet edit because this project's stated
objection to the category is that it reports numbers without the context that makes them
interpretable, and for one release it was doing exactly that.

---

## F11 · First numbers, and two of our own guardrails were broken

**2026-09-06** · stage 5 and 6, rule policies only, zero cost

> **Superseded by F14.** The numbers in this entry were computed on an evaluation set
> that had silently lost every scoped package. They are kept verbatim rather than
> corrected, because the comparison between them and the rebuilt figures is itself the
> evidence in F14. For current results see F14 or `docs/index.html`. The two guardrail
> bugs described below were real and their fixes still stand.

**The result.** Five deterministic policies, 1,915 packages, 383 cases.

```
policy          AUC   scored abstain no_ans  top10% falseflag
popularity    0.539    99.4%   0.1%   0.5%   15.1%  30.0%
random        0.512    99.5%   0.0%   0.5%    9.9%  48.2%
cadence       0.471    98.1%   1.5%   0.5%    8.6%   0.0%
composite     0.461    99.5%   0.0%   0.5%    7.6%   8.4%
age           0.451    99.5%   0.0%   0.5%    8.6%   0.0%

policies beating popularity: none
```

**Nothing beats download count, and download count barely beats chance.** 0.539 against
a 0.512 floor. The three policies built from actual health signals — staleness, cadence
collapse, an aggregate blend — all land *below* chance.

**The direction is inverted, and cleanly so.** Comparing raw features between the groups:

```
              n     days stale   rel/90d      downloads    has repo
controls   1,523           99      13.79      8,786,204         93%
cases        383           81      11.70     22,439,167         98%
```

Packages that received an advisory were **fresher** (81 days versus 99 since last
publish), **2.6x more downloaded**, and **more likely to have a public repository**.

This is F4 arriving in the metrics rather than in the sampling. A vulnerability has to
be *found*. Active, popular, publicly developed packages get audited; quiet ones do not.
**"Stale means risky", the intuition the entire category is built on, points the wrong
way against this ground truth** — not because staleness is safe, but because staleness
is invisible.

**Before publishing any of that, three suspicions were checked. Two were our own bugs.**

**Bug one: "top decile" was not a decile.** `cadence` reported 32.1% case recall in its
riskiest tenth, which looked like a real signal hiding under a bad AUC. It was not. 704
of cadence's 1,878 scores sit at exactly 1.000, so `score >= quantile(0.9)` landed inside
that tie block and silently selected the top **37.5%**. Against a 37.5% slice, 32.1% is
worse than chance. Fixed to take a fixed-size slice; the number fell to 8.6% and the
"finding" evaporated.

**Bug two, introduced while fixing bug one.** The first fix broke ties by package name.
In the unit test where a policy flags everything identically, alphabetical order put
every `case*` ahead of every `ctl*`, and the guardrail reported a **0% false flag rate
for a policy that flags literally everything**. The test caught it within a minute. Ties
are now shared proportionally: a policy whose scores are one flat block gets the
universe's own composition back, which is the honest answer for a policy that expressed
no preference.

**A third suspicion was not a bug, and saying so matters.** `composite` scores span only
0.005 to 0.767 with a median of 0.19, which looked like a crushed signal. AUC depends
only on ordering, so the compression changes nothing: 0.461 is 0.461 either way.
Rescaling would have made the table prettier and the conclusion identical. It was not
done.

**What this episode is really about.** Every AUC in the table above was correct from the
first run. Both bugs were in the numbers we would have used to *explain* the AUCs, and
one of them manufactured a signal that was not there. A benchmark that only checks its
headline is not checking the part most likely to mislead it.

---

## F10 · Two API shapes we did not expect, caught because the arithmetic did not add up

**2026-09-06** · stage 4, fetching exact 2022-12 download volume

**Assumed.** The npm downloads point endpoint takes up to 128 package names and returns a
dictionary keyed by name. One code path handles every case.

**Ran.** Fetched the December 2022 figure for all 1,915 universe members.

**Came back, twice.**

**First: a scoped package poisons the entire batch.**

```
15 batches, 7 failed outright, 896 packages with no figure
{"error":"scoped packages are not currently supported in bulk lookups"}
```

One `@babel/core` in a batch of 128 takes 127 innocent packages down with it. Scoped
names now go one at a time, which works fine on the same endpoint.

> **Corrected 2026-12-26.** This entry used to call the limit undocumented. It is
> documented: npm's own page (`docs/download-counts.md` in the npm/registry repository,
> under Bulk Queries) has said since 2017 that scoped packages are not supported there. We
> learned it from the error, not from the page.

**Second, and the more instructive one: the endpoint returns two different shapes.**

After splitting scoped names out, the numbers still refused to reconcile:

```
849 batches, only 11 failures
...yet 840 packages still had no figure
```

**Eleven failures cannot produce 840 missing values.** The arithmetic was the entire
clue. A bulk query returns `{ "chalk": {...}, "express": {...} }`; a single-package
query returns the record *flat*, `{"downloads": 169508056, "package": "@babel/core"}`,
with no key at all. Reading `body[name]` against a single response yields `undefined`
silently, forever, for every scoped package.

```
before   resolved 1,019   missing 896
after    resolved 1,904   missing  11
```

**Changed.** Both shapes handled explicitly. The remaining 11 overlap almost entirely
with the 9 packuments that genuinely could not be fetched; they stay as rows.

**Why this belongs in FINDINGS rather than a commit message.** Had 840 packages been
accepted as "just missing", `popularity` — the baseline every other policy has to beat —
would have been computed on 56% of the universe while looking entirely healthy. Nothing
would have errored. The leaderboard would have printed. **The only symptom was two
numbers that could not both be true**, which is precisely the class of failure this
benchmark was built to measure, arriving uninvited in our own ingest.

Also worth recording: 52 packages that cleared the 1,000-download threshold in the
2022-11-09 selection snapshot were below it by December. Seven weeks of drift, which is
why the exact figure is fetched rather than the snapshot value reused (F7).

---

## F9 · We checked npm and GitHub for the name, and forgot that research exists

**2026-09-06** · direct verification, prompted by an outside tip

**Assumed.** The project was called `depbench`. Availability had been checked: the npm
name was free and no repository of that name existed under the account. That felt like
diligence.

**Ran.** Verified two claims that a name collision existed, rather than taking them on
trust, and then searched the plain term.

**Came back.** Both claims were true, and understated.

| paper | arXiv | date | benchmark | scope |
|---|---|---|---|---|
| DepRepair | [2607.17957](https://arxiv.org/abs/2607.17957) | 2026-07 | **DepBench** | 95 real dependency-update instances |
| Update from Hell | [2608.30300](https://arxiv.org/abs/2608.30300) | **2026-08-31** | **DEPBENCH** | 203 tasks |

The second was submitted **six days before this repository existed**, and its 203 tasks
include **68 npm/yarn** ones. Not an unrelated field: the same ecosystem, a different
question. Searching the bare term returns both papers as the top three results.

A second candidate died the same way. `foretrace` is an operating security company with
a product line and a LinkedIn page, which is worse than an academic collision: same
sector, and a reader searching the name finds someone else's business.

**Changed.** Renamed to **truthlag**, after the thing three separate findings circle
(F4, F5, F6): the lag between a vulnerability existing and anybody publishing it, a median
of 31.5 months for npm in [Zerouali et al., 2021](https://arxiv.org/abs/2106.06747).
Verified across four surfaces this time rather than two: npm registry,
GitHub search across all of GitHub rather than one account, academic literature, and
operating companies. Zero hits on every one.

**The lesson is F7's, wearing a different face.** F7 said: before building a crawler,
look for the dataset. This one says: before claiming a name, look where names actually
live. Both are the same failure — checking the surfaces that are easy to check and
calling it done.

**Also changed: `*bench` is abandoned as a suffix.** SWE-bench, MTEB, LiveBench,
DepBench, PostTrainBench, LongCLI-Bench. New ones land monthly. Any name ending in
`bench` is a collision waiting for its turn.

---

## F8 · A consistency check fired, and the exception turned out to have a name

**2026-09-06** · stage 3 ingest and snapshot reconstruction

**Assumed.** npm provenance reached GA on 2023-09-26 and entered public beta in April
2023, both after our 2023-01-01 scoring date, so **no package** can carry an attestation
in a correct reconstruction. The snapshot builder asserts exactly that, on the reasoning
that if this is wrong then every other reconstructed field is suspect too.

**Ran.** Ingested packuments for all 1,915 universe members and rebuilt point-in-time
state.

**Came back.** The assertion fired. One package.

```
sigstore  v0.2.0  published 2022-12-08T16:18:41Z  attestation present
  32 of its 40 versions carry attestations
  earliest: 0.2.0 @ 2022-12-08, then 0.3.0 @ 2023-01-05, 0.4.0 @ 2023-01-11
```

`sigstore` is the signing infrastructure npm provenance is built on. **Its own team was
using its own mechanism four months before the public beta and nine months before GA.**
Textbook dogfooding, and it is the one package on the registry for which a pre-GA
attestation is not an anomaly.

**Changed.**

- The assertion is refined rather than removed: **one** pre-GA attestation is expected
  and named; two would still halt the run. Deleting the check because it fired would have
  thrown away the only thing standing between us and a silently wrong reconstruction
- F5's claim is made exact. "No package carried an attestation on the scoring date" was
  very nearly true and is now precisely true with one named exception. The `provenance`
  policy still cannot run retrospectively: a signal present on exactly one of 1,915
  packages has no discriminative power

**Why this is recorded at all.** The check cost nothing and caught something on its first
real run. That it turned out to be a true fact about the ecosystem rather than a bug is
the good case; the point is that a reconstruction producing 1,915 plausible rows would
have looked identical either way.

**Stage 3 results, for the record.**

```
ingest       1,915 attempted, 1,906 fetched, 9 failed
             failures stored as rows with a null payload, so they enter no_answer
             2,668 MB of raw packuments kept, gzipped, content-addressed
snapshot     1,906 reconstructed, 0 with no versions before D
             58 packages shipping an install hook on the scoring date
outcomes     383 advisory (strong), all on cases, zero on controls
             130 deprecated (weak), 89 abandoned under the tightened F2 definition
staleness    758 packages published within 30 days of D, 727 within a year, 2 beyond
```

The `controls_with_advisory = 0` check matters as much as the provenance one: it is what
proves the universe and the outcome join agree about who was hit.

---

## F7 · We rate-limited ourselves, then found the data already existed

**2026-09-06** · probe: direct rate measurement, then a search for prior art

**Assumed.** Filling the control bands needs a download ranking of the whole registry, so
we would enumerate all 4,362,870 packages against the npm downloads API. Roughly 34,000
batched requests.

**Ran.** Measured the sustainable request rate before committing to a three-hour job.

**Came back — first, a lesson about our own conduct.**

```
concurrency 1    8.2 req/s     0 x 429      <- first pass, looked fine
concurrency 3   44.3 req/s     6 x 429
concurrency 5   85.7 req/s    24 x 429      <- "fast" because every request was rejected
```

Then a sustained test, and the real picture:

```
concurrency 1   429 on 52/60 then 58/60   succeeded 10/120
```

The clean first result was the token bucket's initial allowance, not a sustainable rate.
**By probing aggressively we exhausted it and spent the rest of the test being refused.**
The plan had been to run 34,000 requests against a free public API overnight. We were
about to be a bad citizen at scale, and the only reason we found out is that we measured
first.

**Then the actual finding.** The right question was never "how fast may we hammer npm."
It was "has somebody already published this?" They had.
[ecosyste.ms](https://ecosyste.ms) publishes open data releases of its package database,
including **`packages-2022-11-09`**, an 8.91 GB dump whose S3 `Last-Modified` still reads
`Wed, 09 Nov 2022 10:46:31 GMT`.

That is strictly better than what we were going to build:

| | our exhaustive crawl | the ecosyste.ms snapshot |
|---|---|---|
| requests to npm | ~34,000 | **0** |
| time | ~3.5 hours | one download |
| look-ahead bias | none, if done carefully | **none, structurally** — the file was frozen before the scoring date |
| survivorship bias | none | none; the snapshot contains packages that have since died |
| verifiable | by trusting our code | **by an S3 timestamp anyone can check** |

**Changed.**

- Exhaustive crawling is abandoned. The universe is ranked from the 2022-11-09 snapshot
- The snapshot's own `Last-Modified` becomes part of the method's evidence: the ranking
  provably could not have seen the outcome period
- **Licensing was corrected before any data entered the repository.** The ecosyste.ms
  release is CC BY-SA 4.0, which propagates to anything derived from it. Code stays
  Apache-2.0; published datasets are CC BY-SA 4.0 with attribution. See `DATA_LICENSE.md`.
  (Changed on 2026-12-27: all rights to the code are reserved now. The data keeps its license)
- A standing rule, recorded because it nearly cost us three hours and some goodwill:
  **before building a crawler, look for the dataset**

**The residual cost, stated rather than hidden.** The snapshot is dated 2022-11-09 and the
scoring date is 2023-01-01, a gap of seven weeks. Download volumes shift in that time.
The snapshot is therefore used to *rank and select* candidates; the exact download figure
attached to each selected package is fetched from npm for the true 2022-12 window. That
is a few thousand requests, not thirty-four thousand.

---

## F6 · The 2026 advisory surge is real, but the early years are back-fill, and that is a fourth wall

**2026-09-05** · probe: `probe/stage0_backfill_check.py`

**The blocker.** 2026 alone holds 40% of every GHSA record in the npm corpus (2,930 of
7,317). Cases are selected on `published` falling inside the observation window, so if
GitHub had started importing older vulnerabilities in 2026, `published` would be an
import date rather than an event date and the window filter would be quietly pulling
2019-vintage vulnerabilities in as new ones. **The universe could not be frozen until this
was resolved.**

**Ran.** CVE identifiers carry their year, and that is free evidence sitting in the export
already. For every GHSA, compare its publication year against the oldest CVE it aliases.
A 2026 advisory aliasing `CVE-2019-xxxxx` is a back-fill. One aliasing `CVE-2026-xxxxx`
is a genuine new disclosure. Cross-checked against `database_specific.nvd_published_at`,
which is NVD's own date and independent of GitHub's ingestion.

**Came back.**

```
pub     total  no CVE  same yr  1 yr old  2+ yr old   % back-fill
2017       50       4       13         5         28        60.9%
2018      305      13       97       158         37        12.7%
2019      365      94       89        26        155        57.2%
2020      934     634      127        27        146        48.7%
2021      597      54      325       189         25         4.6%
2022      668      49      357        92        170        27.5%
2023      400      39      278        37         44        12.2%
2024      436      38      359        26         13         3.3%
2025      632      59      526        44          3         0.5%
2026     2930     424     2428        73          5         0.2%
```

**The blocker clears.** Of 2,930 advisories published in 2026, **five** alias a CVE two or
more years older. 0.2%. NVD agrees independently: 1,909 of them have an
`nvd_published_at` in 2026 and exactly one in 2025. Two separate sources say the same
thing. `published` tracks the event closely enough to use as the window filter, and the
case pool is sound.

**But the same table exposes a wall we had not found.** Read the early years:

- 2017: **60.9%** of advisories alias a CVE two or more years older
- 2019: **57.2%**
- 2020: **48.7%**, and 634 of that year's 934 records carry **no CVE alias at all** (68%)
- 2022: **27.5%**

**The GitHub Advisory Database was back-filling history at scale through about 2022.** In
those years `published` is an import date, not an event date. The 2020 shape — two thirds
of records with no CVE alias — looks nothing like 2026's 14%.

**Changed.**

- **A fourth constraint on the scoring date, and a harder one than we had.** F5 argued
  early dates were unusable because advisory counts were small. The real reason is worse:
  **in those years the dates themselves are not trustworthy.** A pre-2021 scoring date
  would filter on an import timestamp while believing it was filtering on an event
- **This makes 2023-01-01 a stronger choice, not a weaker one.** Back-fill has fallen to
  12.2% by 2023 and under 3.3% from 2024 on. The window sits almost entirely in the
  regime where publication tracks disclosure
- The blocker on freezing the universe is lifted

---

## F5 · The scoring date is boxed in on both sides, and one signal cannot be tested at all

**2026-09-05** · probe: direct API measurement, prompted by the question "why not use a
twenty year window?"

**Assumed.** The scoring date is a free parameter, and a longer observation window is
strictly better because more outcomes have had time to surface.

**Ran.** Walked the downloads API backwards to find where history ends, plotted GHSA
publication counts by year across the whole corpus, and checked when npm provenance
attestations actually became available.

**Came back — three separate walls.**

**(a) A signal we planned to test did not exist on the scoring date.**
npm provenance entered public beta in April 2023 and reached general availability on
2023-09-26. Our scoring date is 2023-01-01. **On that day, no npm package carried a
provenance attestation.** The `provenance` policy is not weak in the retrospective arm,
it is identically zero — there is no information there to be right or wrong about.

> **Corrected by F8.** One package did carry one: `sigstore`, whose team built the signing
> infrastructure npm provenance rests on. The conclusion stands.

**(b) Download history stops, and stops silently.**

```
2021-03-01 .. 2021-09-01   express: 0 downloads
2021-10-01                 express: 18,061,497
2021-11-01                 express: 17,656,232
```

express did not have zero downloads in 2021. **The API returns `0` rather than an error
once you ask past roughly 2021-10** — a rolling window of about five years. A caller who
does not know this will compute a popularity ranking out of zeros and never see a
failure.

This is exactly the failure mode harness rule 1 exists to catch, found in our own
upstream data source: **a missing value rendered as a real one.** `null` and `0` look
identical, and here the API itself is the one doing the conflating.

**(c) Advisory coverage collapses going backwards, and it is not because software was
safer.**

```
2017     50
2018    305
2019    365
2020    934
2021    597
2022    668
2023    400
2024    436
2025    632
2026  2,930   <- 40% of all GHSA records, in one year
```

Pick a scoring date in 2017 and the case pool is empty, not because packages were sound
but because **nobody was cataloguing**. This is F4's scrutiny bias in its most extreme
form, expressed over time rather than over popularity.

**Changed.**

- **The scoring date is not a free parameter.** It is boxed in: no earlier than the
  download history boundary and the point where advisory cataloguing becomes meaningful,
  no later than the disclosure lag allows. 2023-01-01 sits 15 months clear of the left
  wall with 44 months of observation to the right. That is a constraint satisfied, not
  a preference
- **The `provenance` policy is removed from the retrospective arm**, to be tested only
  prospectively. (Not built yet: the daily job runs the five rules.) Reporting AUC 0.5
  for a signal that could not exist would have been a fabricated result, not a null one
- Ingestion asserts that a zero download figure at a date inside the supported window is
  genuinely zero, and treats out-of-window dates as `no_answer` rather than as zero

**Left open, and promoted to a blocker for the next stage.** 2026 alone accounts for 40%
of all GHSA records. Two possibilities with very different consequences: either
disclosure genuinely spiked, or GitHub began back-filling older vulnerabilities in 2026.
If it is back-filling, `published` dates are not event dates, and our in-window filter is
silently importing old vulnerabilities as new ones — which would corrupt the case pool.
**This must be resolved before the universe is frozen**, by checking whether the affected
version ranges of 2026 advisories point at old releases.

---

## F4 · The base rate runs backwards: advisories concentrate in the most popular packages

**2026-09-05** · probe: `probe/stage0_ghsa_pool.py`

> **Numbers superseded by F14.** The 383 positives and the bands below come from the pool
> that had lost the scoped packages. On the rebuilt 643 cases the bands hold 100, 148, 160
> and 235, so 37% sit above a million monthly downloads, against 5.2% of the packages
> eligible as controls. The direction is the same, and the entry is kept as written.

**Assumed.** Head packages are the best maintained, so the positive rate would be
lowest there and highest in the long tail, where abandonment actually happens. The
design had four download-ranked bands of 1,250 packages each, weighted accordingly.

**Ran.** Took every in-window `GHSA-*` advisory, resolved it to the npm packages it
affects, and filtered down to packages that were genuinely alive on the scoring date.

**Came back.**

```
in-window GHSA advisories                       4,334
  -> distinct packages affected                 1,633
  -> existed before D (2023-01-01)              1,101   (67%)
  -> also released in the year before D           823   (50%)
  -> also >= 1,000 downloads in 2022-12           383   <- usable positives

positives by 2022-12 download volume:
  1,000 - 10,000            42    11%
  10,000 - 100,000          76    20%
  100,000 - 1,000,000       92    24%
  1,000,000+               173    45%
```

**45% of positives are in packages doing over a million downloads a month.** The
assumption was not merely wrong. It was inverted.

**Why, once you see it.** A vulnerability has to be *found* before it can become an
advisory. A package pulling a million downloads a month has security researchers
reading it, bug bounties pointing at it, and scanners hitting it daily. A package
pulling three downloads a month has nobody looking at all. It may be riddled with
holes. It will never get a GHSA.

> **`GHSA-*` is not a measure of how dangerous a package is. It is a measure of how
> closely it was watched.**

That is an observation bias sitting underneath the entire benchmark, and no amount of
sampling fixes it. It can only be declared.

**Changed.**

- Band weights inverted; the universe is weighted toward high-download packages,
  because that is where verifiable outcomes exist at all
- Switched from a cohort to a **case-control design: 383 cases matched roughly 1:4
  with controls, for a universe of about 1,900 packages** rather than 5,000
- **Headline metric changed from `precision@k` to AUC.** Under case-control sampling
  the positive rate is set by the design, not by nature, so precision at a fixed
  budget is not interpretable without reweighting to a base rate we cannot estimate
- LLM cost fell from roughly $24 to under $10, the universe being a quarter the size
- This bias leads the LIMITATIONS section, stated plainly: **we can only evaluate
  signals against outcomes somebody bothered to look for**

---

## F3 · Ground truth is 97% malware advisories, and that would have broken the benchmark

**2026-09-05** · probe: OSV bulk export analysis

**Assumed.** Public OSV advisories give usable ground truth for "this package went bad."

**Ran.** Pulled the full npm export
(`osv-vulnerabilities.storage.googleapis.com/npm/all.zip`, 225 MB, 228,684 records)
and grouped by advisory ID prefix and publication year.

**Came back.**

```
MAL     221,365   (96.8%)
GHSA      7,317   ( 3.2%)
EEF/GSD       2

2025 alone:   MAL = 191,420    GHSA = 632
```

`MAL-*` and `GHSA-*` are not the same phenomenon:

| | `MAL-*` | `GHSA-*` |
|---|---|---|
| what it is | a package an attacker published **to be** malicious | a flaw found in a legitimate package |
| example | `Malicious code in cxp-jquery (npm)` | `Hono allows bypass of CSRF Middleware` |
| existed on the scoring date | mostly no, published later | yes |
| did it "go bad"? | no, it was born bad | **yes, and this is what we predict** |

**Why this would have broken the benchmark.** At thirty times the volume, `MAL-*`
drowns the real signal. Worse, most `MAL-*` packages did not exist on 2023-01-01, so
they cannot take part in a point-in-time backtest at all. Any policy that learned
"packages published in 2025 with no downloads are bad" would have scored beautifully
and measured nothing.

**Changed.** Ground truth is `GHSA-*` only, and the exclusion is stated loudly in the
method, because anyone reproducing this without the filter gets a completely different
and meaningless result. In-window (2023-01-01 to 2026-09-01) that leaves **4,334
advisories affecting 1,633 distinct packages**, an order of magnitude smaller than the
raw count and the right size for a case-control design.

`MAL-*` is kept, not discarded. "Can you spot a malicious package before it gets
flagged" is a legitimate benchmark. It is a different question and does not belong in
this one.

---

## F2 · "Abandoned" captured dead toys, not failures

**2026-09-05** · probe: `probe/stage0_base_rate.py` (seed 20260905)

**Assumed.** A package that stops publishing after the scoring date has gone bad, so
"no releases since D" is a usable outcome.

**Ran.** Sampled 700 packages across the registry, kept the 367 that existed before
2023-01-01, and measured the positive rate by 2022-12 download volume.

**Came back.**

```
bucket        n   positive   rate     dep   adv  aband
1-10        210        206  98.1%       6     0    206
10-100       98         86  87.8%       3     0     86
100-1K       38         21  55.3%       0     0     21
1K-10K       13          7  53.8%       0     0      7
10K-100K      3          1  33.3%       0     0      1
```

**313 of 322 positives (97.2%) rested on `abandoned` alone.** The packages it flagged
look like this:

```
rf-access-control     3 downloads/month     abandoned
rf-amazons3-upload    7 downloads/month     abandoned
rf-api-websocket      3 downloads/month     abandoned
```

Three downloads a month. These are not packages that went bad. **They are packages
that were never alive** — published once years ago and never touched again. A 98%
positive rate is not a finding, it is a definition eating itself: any policy that
learned "low downloads means bad" would have looked excellent and proved nothing.

**Also came back.** The sample is 84% packages under 100 monthly downloads, and none
at all above 100K. **A uniform random sample of npm is almost entirely dead weight.**

**Changed.**

- The universe is restricted to packages that were **alive at D**: at least 1,000
  downloads in 2022-12 **and** at least one release in the 12 months before D
- `abandoned` is tightened to "was actively releasing (3 or more releases in the year
  before D), then stopped completely" — stopping is only a signal if it was going
- Random sampling replaced by case-control on the GHSA pool (see F3)

**A flaw in our own probe, recorded because it would otherwise repeat.** Sampling used
two random letters as a CouchDB `startkey`, which returns runs of *consecutive*
packages — a block of `rf-*` packages all published by one author. That is
alphabetical cluster sampling wearing a random sampling costume. Future sampling must
decorrelate by taking few packages from many windows.

---

## F1 · The registry APIs allow the design, with two constraints worth building around

**2026-09-05** · probe: direct API measurement

**Assumed.** Historical reconstruction is possible and rate limits are the main risk.

**Ran.** Live probes against the replication endpoint, the registry, the downloads
API, and OSV.

**Came back.**

| finding | detail |
|---|---|
| `replicate.npmjs.com/_all_docs` works | reports **4,362,870** packages, so the candidate pool can be the entire registry, with no survivorship bias |
| `skip` is rejected | returns `"Bad Request"`; pagination must use `startkey` |
| the registry is generous | 30 sequential requests, 0 failures, 8 s, no rate-limit headers |
| **the downloads API caps bulk at 128** | 256 returns `400 exceeded max bulk size of 128` |
| **the downloads API throttles** | 40 sequential batches at 4.9 req/s returned **two 429s** |
| OSV has a batch endpoint | `/v1/querybatch` works; the bulk export is better still |

**Survivorship bias, demonstrated rather than asserted.** `request` did **70,489,266**
downloads in 2022-12 and is deprecated today. `left-pad` did 8,844,841 and is likewise
deprecated. Both would be absent from a universe built off today's top-N. **The
universe must be ranked as of the scoring date, not as of today.**

**Changed.** Downloads ingestion is capped at 128 per request, throttled below
3 req/s, with exponential backoff on 429. OSV uses the bulk export rather than
per-package queries.
