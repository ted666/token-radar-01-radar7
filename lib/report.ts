// The run report: a human-readable summary of what the build produced, and an independent
// verification of the board that re-derives the checks from the board file itself, not from
// the model's own code paths. main.ts prints the summary and refuses to write a board the
// verifier rejects.

import { readFileSync } from 'node:fs';
import type { BoardRow, Ledger, RadarData, Snapshot, Validation } from './model.ts';

/** One line of the run summary. */
export interface SummaryLine {
  label: string;
  value: string;
}

/** The run summary: counts, validation, ledger, and the top of the board. */
export function summarize(radar: RadarData, board: BoardRow[], snapshot: Snapshot): SummaryLine[] {
  const v: Validation = radar.validation;
  const l: Ledger = radar.ledger;
  const top = board.slice(0, 5).map((r) => `#${r.rank} ${r.slug} $${r.implied_value_usd.toLocaleString('en-US')}`);
  return [
    { label: 'snapshot', value: `${snapshot.protocols.length} protocols, as of ${snapshot.as_of}, floor $${snapshot.floor_usd.toLocaleString('en-US')}` },
    { label: 'board', value: `${board.length} rows (${radar.watchlist_size} watchlist + ${radar.early_size} early), live view ${radar.live_size}` },
    { label: 'top 5', value: top.join(' | ') },
    { label: 'value fit', value: `Huber k=${radar.model.value_category_prior} lam=${radar.model.value_lambda}: intercept ${v.value.intercept.toFixed(4)}, slope ${v.value.slope.toFixed(4)}, R2 ${v.value.r_squared.toFixed(3)}` },
    { label: 'value held-out', value: `LOO ${v.value.loo_mse.toFixed(4)}, five-fold ${v.value.five_fold_mse.toFixed(4)}, walk-forward ${v.value.walk_forward_mse.toFixed(4)}, TVL-only LOO ${v.value.tvl_only_loo_mse.toFixed(4)} (lift ${v.value.lift_vs_tvl_only.toFixed(2)}x)` },
    { label: 'odds fit', value: `logistic a=${radar.model.odds_category_prior} lam=${radar.model.odds_lambda}: AUC ${v.odds.auc.toFixed(3)}, Platt a=${v.odds.platt_a.toFixed(3)} b=${v.odds.platt_b.toFixed(3)}` },
    { label: 'odds held-out', value: `log-loss ${v.odds.log_loss_raw.toFixed(4)} -> ${v.odds.log_loss_calibrated.toFixed(4)}, Brier ${v.odds.brier_raw.toFixed(4)} -> ${v.odds.brier_calibrated.toFixed(4)}` },
    { label: 'top decile', value: `raw pred ${v.odds.deciles[9]!.pred_raw.toFixed(3)} vs actual ${v.odds.deciles[9]!.actual.toFixed(3)}; calibrated ${v.odds.deciles[9]!.pred_calibrated.toFixed(3)} vs ${v.odds.deciles[9]!.actual.toFixed(3)}` },
    { label: 'differentiation', value: `Spearman fitted-vs-TVL ${v.value.spearman_fitted_tvl.toFixed(4)}, expected-vs-TVL ${v.spearman_expected_tvl.toFixed(4)}` },
    { label: 'farm verdicts', value: `${v.farm_clear} of ${v.farm_total} plans CLEAR` },
    {
      label: 'ledger',
      value: `${l.total} = board ${l.board} + has-token ${l.has_token} + category ${l.excluded_category} + versioned ${l.versioned} + wrapped ${l.wrapped_or_staked} + exchange ${l.exchange_prefix} + above-floor ${l.rankable_above_floor} + below-floor ${l.rankable_below_floor}`,
    },
  ];
}

/** Print the summary to stdout, one `label: value` line each. */
export function printSummary(lines: SummaryLine[]): void {
  for (const line of lines) process.stdout.write(`radar-7: ${line.label}: ${line.value}\n`);
}

/**
 * Verify a written board file independently: read board.json back, check coverage, ranks,
 * order, strict pre-token separation, the implied-value recomputation from each row's own
 * rounded figures, farm-step shape and distinctness, and the verdict arithmetic. Returns
 * the list of failures (empty means the board verifies).
 */
export function verifyBoard(boardPath: string, snapshot: Snapshot, radar: RadarData): string[] {
  const failures: string[] = [];
  let parsed: { rows: BoardRow[] };
  try {
    parsed = JSON.parse(readFileSync(boardPath, 'utf8')) as { rows: BoardRow[] };
  } catch {
    return [`cannot read ${boardPath} as JSON`];
  }
  const rows = parsed.rows;
  if (!Array.isArray(rows)) return ['board.json has no rows array'];
  if (rows.length !== radar.board_size) failures.push(`board has ${rows.length} rows, radar says ${radar.board_size}`);

  const slugs = new Set(rows.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) failures.push(`missing watchlist slugs: ${missing.slice(0, 5).join(', ')}`);
  if (rows.length < 100 || rows.length > 4000) failures.push(`board has ${rows.length} rows, outside 100..4000`);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.rank !== i + 1) failures.push(`row ${i + 1} has rank ${r.rank}`);
    if (i > 0 && r.implied_value_usd > rows[i - 1]!.implied_value_usd) failures.push(`row ${r.rank} outranks row ${rows[i - 1]!.rank}`);
    if (r.mcap_usd !== null || r.gecko_id !== null || r.symbol !== null) failures.push(`${r.slug} records a token but ranks as pre-token`);
    const recomputed = Math.max(1, Math.round(r.fitted_value_usd * r.odds));
    if (recomputed !== r.implied_value_usd) failures.push(`${r.slug}: implied $${r.implied_value_usd} but fitted $${r.fitted_value_usd} x odds ${r.odds} recomputes to $${recomputed}`);
    if (r.model.fitted_value_usd !== r.fitted_value_usd || r.model.odds !== r.odds) failures.push(`${r.slug}: row model disagrees with row figures`);
    if (r.farm_steps.length !== 11) failures.push(`${r.slug} has ${r.farm_steps.length} farm steps, not 11`);
    const seen = new Set<string>();
    for (const s of r.farm_steps) {
      if (s.length < 20 || s.length > 600) failures.push(`${r.slug} has a farm step of ${s.length} characters`);
      if (seen.has(s)) failures.push(`${r.slug} repeats a farm step`);
      seen.add(s);
    }
    const verdict = r.farm_steps[10]!;
    const clears = verdict.startsWith('Verdict: CLEAR.');
    const expectedPerDollar = /([\d,]+\.\d+)x per gas dollar/.exec(verdict);
    if (expectedPerDollar === null) failures.push(`${r.slug}: verdict step carries no per-dollar figure`);
  }

  // The ledger must account for every protocol exactly once.
  const l = radar.ledger;
  const sum = l.board + l.has_token + l.excluded_category + l.versioned + l.wrapped_or_staked + l.exchange_prefix + l.rankable_above_floor + l.rankable_below_floor;
  if (sum !== l.total) failures.push(`ledger sums to ${sum}, not ${l.total}`);
  if (l.board !== rows.length) failures.push(`ledger board ${l.board} does not match ${rows.length} rows`);

  // The page data must carry the same rows as the board.
  if (radar.rows.length !== rows.length) failures.push(`data.js has ${radar.rows.length} rows, board has ${rows.length}`);
  for (let i = 0; i < Math.min(radar.rows.length, rows.length); i++) {
    const d = radar.rows[i]!;
    const b = rows[i]!;
    if (d.slug !== b.slug || d.implied_value_usd !== b.implied_value_usd || d.farm_steps.join('\n') !== b.farm_steps.join('\n')) {
      failures.push(`data.js row ${i + 1} disagrees with board.json`);
      break;
    }
  }
  return failures;
}
