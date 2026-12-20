# crypto-spread-monitor

A zero-config TypeScript CLI and library for comparing live top-of-book spreads (in basis points), mid-prices, and top-level orderbook depth across **Hyperliquid** and 9 major centralised exchanges in a single command.

No API keys are required: every venue is queried through its public L2 orderbook endpoint using typed TypeScript SDKs.

## Supported exchanges (10)

| Exchange | Market | SDK |
| --- | --- | --- |
| Hyperliquid | Perp (`BTC-PERP`) | [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) |
| Binance | Spot (`BTCUSDT`) | [`binance`](https://github.com/sieblyio/binance) |
| Bybit | Spot (`BTCUSDT`) | [`bybit-api`](https://github.com/sieblyio/bybit-api) |
| OKX | Spot (`BTC-USDT`) | [`okx-api`](https://github.com/sieblyio/okx-api) |
| Bitget | Spot (`BTCUSDT`) | [`bitget-api`](https://github.com/sieblyio/bitget-api) |
| KuCoin | Spot (`BTC-USDT`) | [`kucoin-api`](https://github.com/sieblyio/kucoin-api) |
| Gate.io | Spot (`BTC_USDT`) | [`gateio-api`](https://github.com/sieblyio/gateio-api) |
| Coinbase | Spot (`BTC-USD`) | [`coinbase-api`](https://github.com/sieblyio/coinbase-api) |
| Kraken | Spot (`XBTUSD`) | [`@siebly/kraken-api`](https://github.com/sieblyio/kraken-api) |
| HTX | Spot (`BTCUSDT`) | [`@siebly/htx-api`](https://github.com/sieblyio/htx-api) |

## Install from npm

Run it straight away with `npx`:

```bash
npx crypto-spread-monitor --help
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

Watch live spreads every 5 seconds:

```bash
node dist/cli.js --base BTC --watch 5
```

## Programmatic usage

```ts
import { fetchCrossExchangeSpreads } from 'crypto-spread-monitor';

const summary = await fetchCrossExchangeSpreads({
  base: 'BTC',
  quote: 'USDT',
  depth: 5,
});

console.log(summary.snapshots);
console.log('Cheapest ask:', summary.cheapestAsk?.exchange, summary.cheapestAsk?.bestAsk);
console.log('Highest bid:', summary.highestBid?.exchange, summary.highestBid?.bestBid);
```

## Notes

- All market data calls are read-only and require no API keys.
- If you extend this tool to place orders with exchange API keys, always restrict keys to the minimum required permissions and apply strict IP whitelists.

## Underlying SDKs

Built with the MIT-licensed TypeScript exchange SDKs from [Siebly](https://siebly.com) ([docs](https://docs.siebly.com/)).

## Licence

MIT
