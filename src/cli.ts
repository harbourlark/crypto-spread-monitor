#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchCrossExchangeSpreads } from './index.js';
import { formatTable } from './format.js';
import { ALL_EXCHANGES, type ExchangeId } from './types.js';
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

export interface CliOptions {
  base: string;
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
  --quote <COIN>         Quote asset (default: USDT; Coinbase/Kraken use USD)
  --depth <N>            Orderbook levels to sum for top depth (default: ${DEFAULT_DEPTH}, max: 100)
  --exchanges <LIST>     Comma-separated exchanges or "all" (default: all 10)
                         Available: ${ALL_EXCHANGES.join(', ')}
  --timeout <MS>         Per-exchange request timeout in ms (default: ${DEFAULT_TIMEOUT_MS}, max: 60000)
  --json                 Output raw JSON instead of a terminal table
  --watch <SECONDS>      Refresh continuously every N seconds (1 to 3600)
  -v, --version          Print CLI version
  -h, --help             Show this help message

Exit codes: 0 success, 1 runtime failure, 2 invalid usage.
`);
}

const VALUE_FLAGS = new Set(['--base', '--quote', '--depth', '--exchanges', '--timeout', '--watch']);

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

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') return { ...opts, action: 'help' };
    if (arg === '-v' || arg === '--version') return { ...opts, action: 'version' };
    if (arg === '--json') {
      opts.json = true;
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

  return opts;
}

async function runOnce(opts: CliOptions): Promise<boolean> {
  const summary = await fetchCrossExchangeSpreads({
    base: opts.base,
    quote: opts.quote,
    depth: opts.depth,
    exchanges: opts.exchanges,
    timeoutMs: opts.timeoutMs,
  });

  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(formatTable(summary));
  }
  return summary.snapshots.length > 0;
}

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

  const ok = await runOnce(opts);

  if (opts.watchSec > 0) {
    let running = false;
    const timer = setInterval(() => {
      if (running) return;
      running = true;
      if (!opts.json && process.stdout.isTTY) console.clear();
      runOnce(opts)
        .catch((err: unknown) => {
          console.error(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          running = false;
        });
    }, opts.watchSec * 1000);
    const stop = (): void => {
      clearInterval(timer);
      process.exit(0);
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    return 0;
  }

  return ok ? 0 : 1;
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
