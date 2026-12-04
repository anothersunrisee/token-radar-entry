// main.ts — token-radar-01 entrypoint (Node 22 stdlib only).
//
// Reads the sealed snapshot, builds the 240-row board with lib/model.ts,
// and writes the output directory:
//   board.json    { as_of, floor_usd, rows } — the ranked board
//   data.js       window.BOARD_DATA = {...} — the same rows plus stats, for
//                 the dashboard page (no network: the page reads this file)
//   dashboard/    copied from the repo when present
//   screenshots/  copied from the repo when present
//   dossier.json  buildDossier(output, { text_max_bytes: 65536 }) — only
//                 when screenshots/ exists in the output; otherwise skipped
//                 with a stderr warning (screenshots are rendered later)
//
// Deterministic: the snapshot's own as_of is the only date, ties sort by
// slug, and no Date.now() or Math.random() is used anywhere, so two runs
// write byte-identical board.json and data.js.
//
// Usage:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
// Defaults: --input /input/snapshot.json, output $MAKEFUN_OUTPUT_DIR or
// /output.

import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBoard, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

function usageError(message: string): never {
  console.error(`error: ${message}`);
  console.error('usage: node main.ts [--input <snapshot.json>]');
  process.exit(1);
}

function parseArgs(argv: string[]): string | null {
  let input: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--input') {
      if (i + 1 >= argv.length) usageError('--input needs a file or directory argument');
      input = argv[i + 1];
      i++;
    } else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log('usage: node main.ts [--input <snapshot.json>]');
      process.exit(0);
    } else {
      usageError(`unknown argument: ${argv[i]}`);
    }
  }
  return input;
}

/** --input may name the snapshot file itself or the directory holding it. */
function resolveSnapshotPath(input: string | null): string {
  const given = input ?? '/input/snapshot.json';
  if (existsSync(given) && !given.endsWith('.json')) return join(given, 'snapshot.json');
  return given;
}

function copyIfPresent(src: string, dest: string, label: string): boolean {
  if (!existsSync(src)) {
    console.error(`warning: ${label} not found at ${src}, skipping copy`);
    return false;
  }
  cpSync(src, dest, { recursive: true });
  return true;
}

function main(): void {
  const inputPath = resolveSnapshotPath(parseArgs(process.argv.slice(2)));
  if (!existsSync(inputPath)) usageError(`snapshot not found: ${inputPath}`);
  const snapshot = parseSnapshot(readFileSync(inputPath, 'utf8'));

  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });

  const board = buildBoard(snapshot);
  if (board.rows.length === 0) usageError('board is empty: check the snapshot');
  // Defensive check: ranks must be exactly 1..N and values strictly
  // decreasing, or the gate's sorted_by_value row fails. buildBoard already
  // guarantees this; fail here with a clear message rather than writing a
  // board the scorer would refuse.
  for (let i = 0; i < board.rows.length; i++) {
    const row = board.rows[i];
    if (row.rank !== i + 1) usageError(`row ${row.slug} has rank ${row.rank}, expected ${i + 1}`);
    if (i > 0 && row.implied_value_usd >= board.rows[i - 1].implied_value_usd) {
      usageError(`implied value does not decrease at rank ${row.rank} (${row.slug})`);
    }
  }

  const boardJson = {
    as_of: board.as_of,
    floor_usd: board.floor_usd,
    rows: board.rows,
  };
  writeFileSync(join(outDir, 'board.json'), `${JSON.stringify(boardJson, null, 2)}\n`, 'utf8');

  const dataJs = `window.BOARD_DATA = ${JSON.stringify({ ...boardJson, stats: board.stats }, null, 2)};\n`;
  writeFileSync(join(outDir, 'data.js'), dataJs, 'utf8');

  // Dashboard and screenshots are built by a later step; copy them when
  // they exist and warn (but keep going) when they do not.
  const repoRoot = new URL('.', import.meta.url).pathname;
  copyIfPresent(join(repoRoot, 'dashboard'), join(outDir, 'dashboard'), 'dashboard/');
  const hasScreenshots = copyIfPresent(
    join(repoRoot, 'screenshots'),
    join(outDir, 'screenshots'),
    'screenshots/',
  );

  if (hasScreenshots) {
    const dossier = buildDossier(outDir, { text_max_bytes: 65536 });
    writeFileSync(join(outDir, 'dossier.json'), dossier);
  } else {
    console.error('warning: no screenshots/ in output, skipping dossier.json');
  }

  console.error(
    `wrote ${board.rows.length} rows to ${outDir} ` +
      `(watchlist ${board.stats.watchlist_covered}/${snapshot.watchlist.length}, ` +
      `pre-token below floor ${board.stats.pre_token_below_floor}, ` +
      `token-trading excluded ${board.stats.token_trading_excluded})`,
  );
}

main();
