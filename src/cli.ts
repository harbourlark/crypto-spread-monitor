#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchCrossExchangeSpreads } from './index.js';
import { formatTable } from './format.js';
import { formatSpreadsCsv } from './csv.js';
import { openRecording, recordingFormat, type SpreadRecorder } from './record.js';
import {
  fetchSpreadWatchlist,
  formatWatchlist,
  normaliseWatchlist,
  parseWatchlist,
  validateWatchlistConcurrency,
  validateWatchlistSort,
} from './watchlist.js';
import type { WatchlistSort } from './watchlist.js';
import { ALL_EXCHANGES, type CrossExchangeSummary, type ExchangeId } from './types.js';
import {
  DEFAULT_DEPTH,
  DEFAULT_TIMEOUT_MS,
  ValidationError,
  normaliseBase,
  normaliseQuote,
  parseExchangeList,
  validateDepth,
  validateTimeoutMs,
} from './validation.js';

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

class RecordingError extends Error {}

export interface CliOptions {
  base: string;
  pairs?: string[];
  concurrency?: number;
  sort?: WatchlistSort;
  csv?: boolean;
  output?: string;
  quote: string;
  depth: number;
  timeoutMs: number;
  json: boolean;
  watchSec: number;
  exchanges: ExchangeId[];
  action?: 'help' | 'version';
}

function getPackageVersion(): string {
  try {
    const dir = dirname(fileURLToPath(import.meta.url));
    const pkg = JSON.parse(readFileSync(resolve(dir, '../package.json'), 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export function printHelp(): void {
  console.log(`crypto-spread-monitor - Live cross-exchange orderbook spread and depth monitor

Usage:
  crypto-spread [options]

Options:
  --base <COIN>          Base asset (default: BTC)
  --pairs <LIST>         Monitor up to 20 pairs, e.g. BTC,ETH/USDC,SOL
                         Hyperliquid uses the base asset's perpetual orderbook
  --concurrency <N>      Pairs fetched at once with --pairs (default: 2, max: 5)
  --sort <ORDER>         Watchlist order: input, dispersion (widest first), spread (tightest first)
  --quote <COIN>         Quote asset (default: USDT; Coinbase/Kraken use USD)
  --depth <N>            Orderbook levels to sum for top depth (default: ${DEFAULT_DEPTH}, max: 100)
  --exchanges <LIST>     Comma-separated exchanges or "all" (default: all 10)
                         Available: ${ALL_EXCHANGES.join(', ')}
  --timeout <MS>         Per-exchange request timeout in ms (default: ${DEFAULT_TIMEOUT_MS}, max: 60000)
  --json                 Output raw JSON instead of a terminal table
  --csv                  Output CSV instead of a terminal table
  --output <FILE>        Append snapshots to a .csv or .jsonl file
  --watch <SECONDS>      Refresh continuously every N seconds (1 to 3600)
  -v, --version          Print CLI version
  -h, --help             Show this help message

Exit codes: 0 success, 1 runtime failure, 2 invalid usage.
`);
}

const VALUE_FLAGS = new Set(['--base', '--pairs', '--quote', '--depth', '--exchanges', '--timeout', '--watch', '--concurrency', '--sort', '--output']);

function validateWatch(value: string): number {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 3600) {
    throw new CliUsageError(`Invalid --watch value "${value}". Must be between 1 and 3600 seconds.`);
  }
  return seconds;
}

/** Parses CLI arguments. Throws CliUsageError (or ValidationError) on invalid input. */
export function parseArgs(argv: readonly string[]): CliOptions {
  const opts: CliOptions = {
    base: 'BTC',
    quote: 'USDT',
    depth: DEFAULT_DEPTH,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    json: false,
    watchSec: 0,
    exchanges: [...ALL_EXCHANGES],
  };

  let baseGiven = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') return { ...opts, action: 'help' };
    if (arg === '-v' || arg === '--version') return { ...opts, action: 'version' };
    if (arg === '--json') {
      opts.json = true;
      continue;
    }
    if (arg === '--csv') {
      opts.csv = true;
      continue;
    }

    const eq = arg.indexOf('=');
    const name = arg.startsWith('--') && eq > 2 ? arg.slice(0, eq) : arg;
    if (!VALUE_FLAGS.has(name)) {
      throw new CliUsageError(`Unknown argument: ${arg}. Run with --help for usage.`);
    }

    let value: string;
    if (name !== arg) {
      value = arg.slice(eq + 1);
    } else {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-')) {
        throw new CliUsageError(`Missing value for ${name}.`);
      }
      value = next;
      i += 1;
    }
    if (value.trim() === '') {
      throw new CliUsageError(`Missing value for ${name}.`);
    }

    switch (name) {
      case '--base':
        opts.base = normaliseBase(value);
        baseGiven = true;
        break;
      case '--pairs':
        opts.pairs = parseWatchlist(value);
        break;
      case '--concurrency':
        opts.concurrency = validateWatchlistConcurrency(value);
        break;
      case '--sort':
        opts.sort = validateWatchlistSort(value);
        break;
      case '--output':
        if (!recordingFormat(value)) {
          throw new CliUsageError('Invalid --output file. Use a file ending in .csv or .jsonl.');
        }
        opts.output = value;
        break;
      case '--quote':
        opts.quote = normaliseQuote(value);
        break;
      case '--depth':
        opts.depth = validateDepth(value);
        break;
      case '--timeout':
        opts.timeoutMs = validateTimeoutMs(value);
        break;
      case '--watch':
        opts.watchSec = validateWatch(value);
        break;
      case '--exchanges':
        opts.exchanges = parseExchangeList(value);
        break;
    }
  }

  if (opts.json && opts.csv) {
    throw new CliUsageError('Use either --json or --csv, not both.');
  }
  if (opts.pairs) {
    if (baseGiven) throw new CliUsageError('Use either --base or --pairs, not both.');
    normaliseWatchlist(opts.pairs, opts.quote);
  } else if (opts.concurrency !== undefined || opts.sort !== undefined) {
    throw new CliUsageError('--concurrency and --sort require --pairs.');
  }

  return opts;
}

async function runOnce(opts: CliOptions, recorder?: SpreadRecorder): Promise<boolean> {
  const common = {
    quote: opts.quote,
    depth: opts.depth,
    exchanges: opts.exchanges,
    timeoutMs: opts.timeoutMs,
  };
  let summaries: CrossExchangeSummary[];
  let jsonValue: unknown;
  let table: string;
  if (opts.pairs) {
    const watchlist = await fetchSpreadWatchlist({
      ...common,
      pairs: opts.pairs,
      concurrency: opts.concurrency,
      sort: opts.sort,
    });
    summaries = watchlist.pairs;
    jsonValue = watchlist;
    table = opts.csv ? '' : formatWatchlist(watchlist);
  } else {
    const summary = await fetchCrossExchangeSpreads({ ...common, base: opts.base });
    summaries = [summary];
    jsonValue = summary;
    table = opts.csv ? '' : formatTable(summary);
  }

  try {
    recorder?.write(summaries);
  } catch (err) {
    throw new RecordingError(err instanceof Error ? err.message : String(err));
  }

  if (opts.json) {
    console.log(JSON.stringify(jsonValue, null, 2));
  } else if (opts.csv) {
    console.log(formatSpreadsCsv(summaries, { header: !csvStarted }));
    csvStarted = true;
  } else {
    console.log(table);
  }
  return summaries.some((summary) => summary.snapshots.length > 0);
}

let csvStarted = false;

export async function runCli(argv: readonly string[]): Promise<number> {
  const opts = parseArgs(argv);
  if (opts.action === 'help') {
    printHelp();
    return 0;
  }
  if (opts.action === 'version') {
    console.log(getPackageVersion());
    return 0;
  }

  csvStarted = false;
  const recorder = opts.output ? openRecording(opts.output) : undefined;
  let keepOpen = false;
  try {
    const ok = await runOnce(opts, recorder);

    if (opts.watchSec > 0) {
      let running = false;
      const timer = setInterval(() => {
        if (running) return;
        running = true;
        if (!opts.json && !opts.csv && process.stdout.isTTY) console.clear();
        runOnce(opts, recorder)
          .catch((err: unknown) => {
            console.error(err instanceof Error ? err.message : String(err));
            if (err instanceof RecordingError) {
              clearInterval(timer);
              recorder?.close();
              process.exit(1);
            }
          })
          .finally(() => {
            running = false;
          });
      }, opts.watchSec * 1000);
      const stop = (): void => {
        clearInterval(timer);
        recorder?.close();
        process.exit(0);
      };
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      keepOpen = true;
      return 0;
    }

    return ok ? 0 : 1;
  } finally {
    if (!keepOpen) recorder?.close();
  }
}

function isEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  runCli(process.argv.slice(2))
    .then((code) => {
      if (code !== 0) process.exitCode = code;
    })
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = err instanceof CliUsageError || err instanceof ValidationError ? 2 : 1;
    });
}
