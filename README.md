# crypto-spread-monitor

[![npm version](https://img.shields.io/npm/v/crypto-spread-monitor.svg)](https://www.npmjs.com/package/crypto-spread-monitor)

A zero-config TypeScript CLI and library for comparing live top-of-book spreads (in basis points), mid-prices, and top-level orderbook depth across **Hyperliquid** and 9 major centralised exchanges in a single command.

No API keys are required: every venue is queried through its public L2 orderbook endpoint using the typed TypeScript SDKs from [Siebly](https://siebly.io) ([siebly.com](https://siebly.com), [docs](https://docs.siebly.com/)). Each exchange request has its own timeout, repeated calls reuse lazily created SDK clients, and invalid inputs are rejected before any request is sent.

## Supported exchanges (all 10 active Siebly SDKs)

| Exchange | Market | SDK | Documentation |
| --- | --- | --- | --- |
| Hyperliquid | Perp (`BTC-PERP`) | [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) | [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/) |
| Binance | Spot (`BTCUSDT`) | [`binance`](https://github.com/sieblyio/binance) | [docs.siebly.com/binance/](https://docs.siebly.com/binance/) |
| Bybit | Spot (`BTCUSDT`) | [`bybit-api`](https://github.com/sieblyio/bybit-api) | [docs.siebly.com/bybit/](https://docs.siebly.com/bybit/) |
| OKX | Spot (`BTC-USDT`) | [`okx-api`](https://github.com/sieblyio/okx-api) | [docs.siebly.com/okx/](https://docs.siebly.com/okx/) |
| Bitget | Spot (`BTCUSDT`) | [`bitget-api`](https://github.com/sieblyio/bitget-api) | [docs.siebly.com/bitget/](https://docs.siebly.com/bitget/) |
| KuCoin | Spot (`BTC-USDT`) | [`kucoin-api`](https://github.com/sieblyio/kucoin-api) | [docs.siebly.com/kucoin/](https://docs.siebly.com/kucoin/) |
| Gate.io | Spot (`BTC_USDT`) | [`gateio-api`](https://github.com/sieblyio/gateio-api) | [docs.siebly.com/gateio/](https://docs.siebly.com/gateio/) |
| Coinbase | Spot (`BTC-USD`) | [`coinbase-api`](https://github.com/sieblyio/coinbase-api) | [docs.siebly.com/coinbase/](https://docs.siebly.com/coinbase/) |
| Kraken | Spot (`XBTUSD`) | [`@siebly/kraken-api`](https://github.com/sieblyio/kraken-api) | [docs.siebly.com/kraken/](https://docs.siebly.com/kraken/) |
| HTX | Spot (`BTCUSDT`) | [`@siebly/htx-api`](https://github.com/sieblyio/htx-api) | [docs.siebly.com/htx/](https://docs.siebly.com/htx/) |

## Install from npm

Run it straight away with `npx`:

```bash
npx crypto-spread-monitor --base BTC
```

Or install it globally to get the `crypto-spread` command:

```bash
npm install -g crypto-spread-monitor
crypto-spread --help
```

Use it as a library in your own project:

```bash
npm install crypto-spread-monitor
```

Requires Node.js 20 or newer.

## Quick start

```bash
npm install
npm run build
node dist/cli.js --base BTC
```

### Examples

Compare ETH spreads across all 10 exchanges:

```bash
node dist/cli.js --base ETH --depth 5
```

Focus on Hyperliquid, Binance, OKX, and Kraken with JSON output:

```bash
node dist/cli.js --base SOL --exchanges hyperliquid,binance,okx,kraken --json
```

Give each exchange at most 3 seconds to respond:

```bash
node dist/cli.js --base BTC --timeout 3000
```

Watch live spreads every 5 seconds:

```bash
node dist/cli.js --base BTC --watch 5
```

## CLI options

```text
--base <COIN>          Base asset (default: BTC)
--pairs <LIST>         Monitor up to 20 pairs, e.g. BTC,ETH/USDC,SOL
--concurrency <N>      Pairs fetched at once with --pairs (default: 2, max: 5)
--sort <ORDER>         Watchlist order: input, dispersion (widest first), spread (tightest first)
--quote <COIN>         Quote asset (default: USDT; Coinbase/Kraken use USD)
--depth <N>            Orderbook levels to sum for top depth (default: 5, max: 100)
--exchanges <LIST>     Comma-separated exchanges or "all" (default: all 10)
--timeout <MS>         Per-exchange request timeout in ms (default: 8000, max: 60000)
--json                 Output raw JSON instead of a terminal table
--csv                  Output CSV instead of a terminal table
--output <FILE>        Append snapshots to a .csv or .jsonl file
--watch <SECONDS>      Refresh continuously every N seconds (1 to 3600)
-v, --version          Print CLI version
-h, --help             Show this help message
```

Flags accept either `--flag value` or `--flag=value`. Exchange names are case-insensitive and duplicates are removed. Unknown flags, missing values, and invalid values print an error and exit with code 2. If every selected exchange fails, the CLI exits with code 1.

## Monitor several pairs and record history

Compare up to 20 pairs in one table. A bare asset uses `--quote` (default `USDT`); an explicit pair such as `ETH/USDC` keeps its own quote asset. Use `/`, `-`, or `_` to separate a pair. Duplicates are removed. Hyperliquid always uses the base asset's perpetual orderbook, regardless of the quote asset.

```bash
node dist/cli.js --pairs BTC,ETH/USDC,SOL,XRP --sort dispersion
```

Two pairs are fetched at a time by default, with each pair querying all selected exchanges in parallel. Use `--concurrency` to fetch between 1 and 5 pairs at once. `--sort dispersion` shows the largest difference in mid-prices between exchanges first, and `--sort spread` shows the tightest bid/ask spread first. Dispersion requires data from at least two exchanges.

Export the same data as CSV, or append every snapshot to a file:

```bash
node dist/cli.js --pairs BTC,ETH,SOL --csv > spreads.csv
node dist/cli.js --pairs BTC,ETH,SOL --watch 30 --output spreads-history.csv
node dist/cli.js --base BTC --watch 10 --output btc-history.jsonl
```

CSV contains one row per pair and exchange, including rows for exchanges that failed. JSONL contains one complete pair summary per line, matching the objects returned for individual pairs. Existing recording files are appended to, never overwritten. The parent directory must already exist.

Library usage:

```ts
import { fetchSpreadWatchlist, formatSpreadsCsv } from 'crypto-spread-monitor';

const watchlist = await fetchSpreadWatchlist({
  pairs: ['BTC', 'ETH/USDC', 'SOL'],
  concurrency: 2,
  sort: 'spread',
});

for (const entry of watchlist.pairs) {
  console.log(entry.pair, entry.stats.medianMidPrice, entry.stats.tightestVenue);
}

const csv = formatSpreadsCsv(watchlist.pairs);
```

If the `AbortSignal` passed to `fetchSpreadWatchlist` is aborted, completed pairs are retained and unfinished pairs report aborted requests.

## Programmatic usage

```ts
import { fetchCrossExchangeSpreads } from 'crypto-spread-monitor';

const controller = new AbortController();

const summary = await fetchCrossExchangeSpreads({
  base: 'BTC',
  quote: 'USDT',
  depth: 5,
  exchanges: ['hyperliquid', 'okx', 'kraken'],
  timeoutMs: 8_000,
  signal: controller.signal,
});

console.log(summary.snapshots);
console.log('Cheapest ask:', summary.cheapestAsk?.exchange, summary.cheapestAsk?.bestAsk);
console.log('Highest bid:', summary.highestBid?.exchange, summary.highestBid?.bestBid);
```

Invalid inputs throw a `ValidationError`. Exchanges that fail or time out are listed in `summary.errors`, so one slow venue does not hide the others. Importing the package never runs the CLI; the command only starts when `dist/cli.js` is executed directly.

Other exports include `fetchExchangeBook`, `resetExchangeClients`, `formatTable`, `ALL_EXCHANGES`, and the validation helpers (`normaliseBase`, `normaliseQuote`, `validateDepth`, `validateExchanges`, `validateTimeoutMs`, `parseExchangeList`).

## Zero-network analytics subpath

Import pure spread, liquidity, and cross-venue quote analytics from `crypto-spread-monitor/analytics` without pulling in exchange clients or opening network connections:

```ts
import {
  computeCrossVenueQuotes,
  computeVenueSpreadStats,
  rankVenuesByLiquidity,
  summariseMultiSnapshotHistory,
} from 'crypto-spread-monitor/analytics';

const stats = computeVenueSpreadStats(summary.snapshots);
const ranked = rankVenuesByLiquidity(summary.snapshots);
const quotes = computeCrossVenueQuotes(summary.snapshots, { feeBpsPerLeg: 2 });
const history = summariseMultiSnapshotHistory([summary]);

console.log({
  medianMid: stats.medianMidPrice,
  dispersionBps: stats.dispersionBps,
  tightestVenue: stats.tightestVenue,
  topRanked: ranked[0]?.exchange,
  bestPair: quotes.pairs[0],
  historyVenues: history.exchanges.length,
});
```

## Development and live smoke check

```bash
npm install
npm run typecheck
npm run build
npm test
npm run smoke
```

`npm test` runs the deterministic offline unit test suites, and `npm run smoke` checks input validation, then queries live mainnet orderbooks on Hyperliquid, OKX, and Kraken without API keys and verifies the spread and cross-venue calculations.

## Security note

All market data calls are read-only and require no API keys. If you extend this tool with authenticated endpoints, for example to place orders with exchange API keys, always apply strict IP whitelists to your keys and grant only the minimum permissions needed for the required capabilities. Never commit keys or secrets to source control. See [SECURITY.md](./SECURITY.md) for reporting guidance.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).

## Licence

MIT
