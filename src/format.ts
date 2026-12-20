import type { CrossExchangeSummary } from './types.js';

function pad(str: string, width: number, right = false): string {
  if (str.length >= width) return str;
  return right ? ' '.repeat(width - str.length) + str : str + ' '.repeat(width - str.length);
}

function fmtUsd(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}k`;
  return `$${value.toFixed(0)}`;
}

function fmtPrice(value: number): string {
  if (value >= 1_000) return value.toFixed(2);
  if (value >= 1) return value.toFixed(4);
  return value.toFixed(6);
}

export function formatTable(summary: CrossExchangeSummary): string {
  const lines: string[] = [];
  lines.push(`Cross-Exchange Orderbook Spreads: ${summary.base}/${summary.quote} (${summary.fetchedAt})`);
  lines.push('');

  const header = [
    pad('EXCHANGE', 13),
    pad('SYMBOL', 12),
    pad('BEST BID', 13, true),
    pad('BEST ASK', 13, true),
    pad('SPREAD (bps)', 13, true),
    pad('TOP BID DEPTH', 15, true),
    pad('TOP ASK DEPTH', 15, true),
  ].join('  ');

  lines.push(header);
  lines.push('-'.repeat(header.length));

  for (const s of summary.snapshots) {
    lines.push(
      [
        pad(s.exchange, 13),
        pad(s.symbol, 12),
        pad(fmtPrice(s.bestBid), 13, true),
        pad(fmtPrice(s.bestAsk), 13, true),
        pad(s.spreadBps.toFixed(2), 13, true),
        pad(fmtUsd(s.topDepthBidUsd), 15, true),
        pad(fmtUsd(s.topDepthAskUsd), 15, true),
      ].join('  '),
    );
  }

  if (summary.cheapestAsk && summary.highestBid && summary.crossSpreadUsd !== undefined && summary.crossSpreadBps !== undefined) {
    lines.push('');
    lines.push(
      `Cheapest ask: ${summary.cheapestAsk.exchange} @ ${fmtPrice(summary.cheapestAsk.bestAsk)} | Highest bid: ${summary.highestBid.exchange} @ ${fmtPrice(summary.highestBid.bestBid)}`,
    );
    const sign = summary.crossSpreadUsd >= 0 ? '+' : '';
    lines.push(
      `Cross-venue top-of-book delta: ${sign}${summary.crossSpreadUsd.toFixed(2)} USD (${sign}${summary.crossSpreadBps.toFixed(2)} bps)`,
    );
  }

  if (summary.errors.length > 0) {
    lines.push('');
    lines.push('Errors:');
    for (const err of summary.errors) {
      lines.push(`  - ${err.exchange}: ${err.error}`);
    }
  }

  return lines.join('\n');
}
