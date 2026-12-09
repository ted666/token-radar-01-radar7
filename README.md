[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ted666/token-radar-01-radar7/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ted666/token-radar-01-radar7/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Radar — radar-7

A pre-token radar for [token-radar-01](https://make.fun/bounty/token-radar-01): 186 strictly
pre-token protocols ranked by implied value — a Huber size curve times the Platt-calibrated
odds of listing a token. Every figure follows from the sealed DeFiLlama snapshot
(758 protocols, as of 2026-11-14); no protocol name is special-cased.

## What changed since radar-6

1. **Pre-token is strict now.** A row ranks only when its market cap, CoinGecko id *and*
   symbol are all null — the kit's own rule, and the rule the snapshot's watchlist is built
   on (all 40 watchlist rows pass it). Radar-6 tested only the market cap, so protocols
   that record a symbol (morpho-blue MORPHO, ethena-usde ENA, sparklend SPK, …) ranked as
   pre-token. Radar-7 does not. Board: 186 rows (40 watchlist + 146 early).
2. **The value fit is Huber-IRLS, not plain ridge.** The log-ratio log(mcap/TVL) is heavy
   tailed (min −8.29, max 5.99); Huber downweights the extremes. Held-out: LOO 4.4772 vs
   4.4515 (OLS), walk-forward 3.9113 vs 4.1646, R² 0.218 vs 0.183.
3. **The category prior is k=20, not k=80.** Categories genuinely differ in mcap/TVL (the
   shrunk means span 0.82 log points at k=20 vs 0.22 at k=80). The fitted ranking
   differentiates more: Spearman with TVL 0.96 vs 1.00 at k=80.
4. **The odds are Platt-calibrated, and now read the record's unreported markers.** The raw
   logistic underprices the top decile (predicted 0.25 vs actual 0.53 out-of-fold); the
   two-parameter Platt map fitted on the out-of-fold predictions brings it to 0.48 vs 0.53,
   Brier 0.1567 → 0.1447, log-loss 0.4845 → 0.4553. Platt is monotone: it prices, it does
   not re-rank, so AUC is the same before and after calibration.
5. **The odds fit gained the two unreported-field markers.** Five base features plus a flag
   for a missing `listed_at` and one for a missing `change_7d` (category prior raised to a=80). This is the first change that beats the base-5 odds fit
   *before* calibration: out-of-fold AUC 0.684 → **0.725** (five-fold, seed 20261127) and
   0.691 ± 0.013 → **0.723 ± 0.007** averaged over ten shuffle seeds. The missing-date flag
   is a genuine predictor (37% of such rows record a token against 18% of the rest, and 71 of
   the 113 are still tokenless), not a proxy for the label — the label's own columns (market
   cap, CoinGecko id, symbol) are never features.

6. **The odds fit gained three name-form features (round 2, extended in round 3).** A flag for a name that ends in a
   release suffix (`Aave V3`, `Blend Pools V2`) and the name's whitespace-separated word count.
   All three mark a record as a *sub-unit* of another protocol rather than a protocol CoinGecko
   tracks on its own, and all three are negative predictors of the label, not proxies for it:
   release-suffixed names record a token 1.3% of the time against 23.1% of the rest (78 rows), and
   the token rate falls 36.6% (one word, n=243) → 15.0% (two words, n=413) → 6.5% (three, n=92).
   Round 3 added the sharpest of them, the **name family**: log(1 + how many protocols in the
   snapshot share the name's first token). A protocol whose first token is unique records a token
   27.7% of the time, one with a single sibling 9.5%, one with two or three 1.2%. Held-out, the
   three together lift the five-fold out-of-fold AUC from 0.7246 to **0.8147** (seed 20261127) and
   0.7229 ± 0.0067 to **0.8140 ± 0.0030** over ten shuffle seeds (the ridge penalty rises from
   lambda 1 to 2 as the feature count grows), with log-loss 0.4845 → 0.4377 and Brier 0.1567 →
   0.1438. The label's own columns are still never read, and no protocol name is hardcoded: the
   suffix rule is the same generic DefiLlama release-marker rule the board's own exclusion uses,
   and the word count, the first token and the family count are plain tokenizers over the names
   the snapshot already carries.

What did *not* beat the base-5 odds fit (all out-of-fold AUC, five-fold seed 20261127): wide
interactions 0.681, category dummies 0.685, gradient boosting 0.613–0.629, best single
feature 0.649, Ethereum/Solana/Base flags 0.678–0.685, logTVL² 0.681, logTVL×growth 0.682,
an unrestricted single age term 0.682, a rank-average ensemble with the base-5 fit 0.691. Round 3
re-tested the name-form neighbourhood on top of the round-2 fit and found the family count, then
measured twenty-two other additions that did not earn their place (best of them +0.0014): slug
version suffix, hyphen-token counts, generic unit words, name digits, digit endings, word-count
dummies, the 1-word/multi-word × release-suffix cross, name length, uppercase share, slug
segments, logTVL², a logTVL spline, a logTVL ECDF rank, has-Ethereum / non-EVM flags, a data-driven
chain listing rate, max chain rate, release-suffix × word count, word count × logTVL, word count ×
missing date, parent / child-of flags, and two of those bundled. The leaders' claimed 0.84 is
still not reproducible from this snapshot with honest held-out validation, by any method tried;
the gap is now about 0.025. See `RADAR7-NOTES.md` for the full evidence tables.

## Model

- **Value.** Reference set: the 128 protocols whose token trades with a market cap above
  zero; y = log(mcap/TVL). Stage 1: shrunk category means (prior k=20). Stage 2: Huber-IRLS
  ridge on logTVL alone (lambda 10, delta 1.5). Fitted value = exp(category effect +
  intercept + slope × logTVL) × TVL. Full fit: intercept −0.2785, slope −0.4116.
- **Odds.** P(the protocol lists a token on CoinGecko): two-stage ridge logistic on logTVL,
  winsorized 7-day growth, age rise, age fall, log chain count, a marker for each of the two
  fields the record leaves unreported (listing date, 7-day change), and three markers of the
  record's name form (release suffix, word count, name family) (category prior a=80, lambda 2),
  then Platt calibration. Out-of-fold AUC 0.815, log-loss 0.4377, Brier 0.1438.
- **Implied value.** Fitted value × calibrated odds, rounded to the dollar. The detail view
  recomputes it from the row's own figures.
- **Farm plans.** Ten actions plus a costed verdict per row: 12 on-chain actions at the main
  chain's gas plus 6 hours over four weeks; a plan CLEARS when the expected value covers at
  least 10x the gas and the odds are at least 5%.

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

Writes `out/board.json`, `out/data.js`, `out/dashboard/` (3 files), `out/screenshots/`
(3 images) and `out/dossier.json`. The build refuses a board that fails coverage, order,
strict pre-token separation, or the farm-step rules, and re-verifies `board.json`
independently before writing the dossier.

## Layout

- `main.ts` — entry point: read snapshot, build, verify, write outputs and dossier.
- `lib/model.ts` — the model: Huber value fit, logistic odds fit, Platt calibration, strict
  pre-token board rule, farm plans, validation, and the 758-accounted ledger.
- `lib/report.ts` — the run summary and the independent board verifier.
- `dashboard/` — the static page: sortable/filterable board, live-token view, model panel
  with held-out numbers and calibration deciles, detail view with recomputation check.
- `screenshots/` — the board, a detail view, and a filtered view of the built dashboard.
- `vendor/makefun-board.ts` — make.fun's dossier library, copied byte-identical from the kit.
