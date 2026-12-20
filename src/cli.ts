#!/usr/bin/env node
import { fetchCrossExchangeSpreads } from './exchanges.js';
import { formatTable } from './format.js';
import { ALL_EXCHANGES, type ExchangeId } from './types.js';

function printHelp(): void {
  console.log(`crypto-spread-monitor - Live cross-exchange orderbook spread and depth monitor

Usage:
  crypto-spread [options]

Options:
  --base <COIN>          Base asset (default: BTC)
  --quote <COIN>         Quote asset (default: USDT; Coinbase/Kraken use USD)
  --depth <N>            Orderbook levels to sum for top depth (default: 5)
  --exchanges <LIST>     Comma-separated exchanges (default: all 10)
                         Available: ${ALL_EXCHANGES.join(', ')}
  --json                 Output raw JSON instead of a terminal table
  --watch <SECONDS>      Refresh continuously every N seconds
  -h, --help             Show this help message
`);
}

function parseArgs(argv: string[]) {
  let base = 'BTC';
  let quote = 'USDT';
  let depth = 5;
  let json = false;
  let watchSec = 0;
  let exchanges: ExchangeId[] | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      printHelp();
      process.exit(0);
    } else if (arg === '--base' && argv[i + 1]) {
      base = argv[++i];
    } else if (arg === '--quote' && argv[i + 1]) {
      quote = argv[++i];
    } else if (arg === '--depth' && argv[i + 1]) {
      depth = Math.max(1, Number(argv[++i]) || 5);
    } else if (arg === '--exchanges' && argv[i + 1]) {
      const requested = argv[++i].split(',').map((s) => s.trim().toLowerCase());
      const valid = requested.filter((e): e is ExchangeId =>
        (ALL_EXCHANGES as readonly string[]).includes(e),
      );
      if (valid.length === 0) {
        console.error(`No valid exchanges found. Choose from: ${ALL_EXCHANGES.join(', ')}`);
        process.exit(1);
      }
      exchanges = valid;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--watch' && argv[i + 1]) {
      watchSec = Math.max(1, Number(argv[++i]) || 5);
    }
  }

  return { base, quote, depth, json, watchSec, exchanges };
}

async function runOnce(opts: ReturnType<typeof parseArgs>): Promise<void> {
  const summary = await fetchCrossExchangeSpreads({
    base: opts.base,
    quote: opts.quote,
    depth: opts.depth,
    exchanges: opts.exchanges,
  });

  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(formatTable(summary));
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  await runOnce(opts);

  if (opts.watchSec > 0) {
    setInterval(() => {
      if (!opts.json) console.clear();
      void runOnce(opts);
    }, opts.watchSec * 1000);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
