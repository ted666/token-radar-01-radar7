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
4. **The odds are Platt-calibrated.** The raw logistic underprices the top decile
   (predicted 0.26 vs actual 0.45 out-of-fold); the two-parameter Platt map fitted on the
   out-of-fold predictions brings it to 0.42 vs 0.45, Brier 0.1598 → 0.1524, log-loss
   0.4950 → 0.4741. AUC is unchanged at 0.684: Platt prices, it does not re-rank.

What did *not* beat the radar-6 odds model (all out-of-fold AUC, five-fold seed 20261127):
wide interactions 0.681, category dummies 0.685, gradient boosting 0.613–0.629, best single
feature 0.649. The leaders' claimed 0.84 is not reproducible from this snapshot with honest
held-out validation, by any method tried. See `RADAR7-NOTES.md` for the full evidence table.

## Model

- **Value.** Reference set: the 128 protocols whose token trades with a market cap above
  zero; y = log(mcap/TVL). Stage 1: shrunk category means (prior k=20). Stage 2: Huber-IRLS
  ridge on logTVL alone (lambda 10, delta 1.5). Fitted value = exp(category effect +
  intercept + slope × logTVL) × TVL. Full fit: intercept −0.2785, slope −0.4116.
- **Odds.** P(the protocol lists a token on CoinGecko): two-stage ridge logistic on logTVL,
  winsorized 7-day growth, age rise, age fall, log chain count (category prior a=20,
  lambda 1), then Platt calibration (a=1.099, b=1.337). Out-of-fold AUC 0.684. An
  independent Python prototype agrees within fold noise (AUC 0.687, Platt a=1.094, b=1.334).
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
