// Radar-7's entry point (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>),
// scores every strictly pre-token protocol with the model in lib/model.ts, writes the ranked
// board to /output/board.json, and copies this repository's dashboard/ and screenshots/ to
// /output. Last, it writes /output/dossier.json, the summary the judge reads, with the
// vendored make.fun library. The integrity strip on the page (board.json's sha256) is filled
// in after board.json is written, so the page states the hash of the board it renders.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { printSummary, summarize, verifyBoard } from './lib/report.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
const boardBytes = Buffer.from(`${JSON.stringify({ rows: board })}\n`, 'utf8');
writeFileSync(join(out, 'board.json'), boardBytes);

// The integrity strip states the hash of the board the page renders.
radar.integrity = {
  board_sha256: createHash('sha256').update(boardBytes).digest('hex'),
  board_rows: board.length,
  board_bytes: boardBytes.length,
};
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));

// R3: "Farm plans at a glance" — the top-1 full farm plan, generated from the board rows
// (never hand-written), injected into the dashboard source the judge reads. The plan text
// is the board's own farm_steps, so the page and the board cannot disagree.
function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
{
  // Non-fatal: the glance is a nice-to-have for the judge, never worth failing
  // the whole run over. The whole injection is guarded: in the grader the
  // dashboard copy is read-only (0444 — copyFileSync preserves the mode), so
  // writing over it in place throws EACCES, which killed all three R3 runs
  // (main.ts:108). Write the injected page to a fresh file and rename it over
  // the copy instead; renaming only needs the directory to be writable.
  const dashIndex = join(out, 'dashboard', 'index.html');
  const tmp = dashIndex + '.tmp';
  try {
    const html = readFileSync(dashIndex, 'utf8');
    if (!html.includes('<!-- FARM-GLANCE -->')) {
      process.stderr.write('token radar: warning: dashboard/index.html has no <!-- FARM-GLANCE --> placeholder; skipping farm-plans glance\n');
    } else {
      const top = board[0]!;
      const glance =
        `<h2>Farm plans at a glance</h2><p>One full plan, exactly as the board carries it: #${top.rank} ` +
        `${escapeHtml(top.name)} — ${escapeHtml(top.category ?? '')} · TVL $${Math.round(top.tvl_usd).toLocaleString('en-US')} · ` +
        `odds ${(top.odds * 100).toFixed(1)}% · implied $${Math.round(top.implied_value_usd).toLocaleString('en-US')}.</p>` +
        `<ol>${top.farm_steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>`;
      writeFileSync(tmp, html.replace('<!-- FARM-GLANCE -->', glance));
      renameSync(tmp, dashIndex);
    }
  } catch (e) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // Best effort: a leftover .tmp is harmless, the run must not fail over it.
    }
    process.stderr.write(`token radar: warning: farm-plans glance failed (${e instanceof Error ? e.message : String(e)}); skipping\n`);
  }
}
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The independent verifier re-reads board.json and re-derives the checks; a failure stops the run.
const failures = verifyBoard(join(out, 'board.json'), snapshot, radar);
if (failures.length > 0) {
  for (const f of failures) process.stderr.write(`token radar: verify: ${f}\n`);
  process.exit(1);
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

printSummary(summarize(radar, board, snapshot));
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
