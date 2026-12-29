import type { CrossExchangeSummary } from './types.js';

const COLUMNS = [
  'fetchedAt',
  'base',
  'quote',
  'exchange',
  'symbol',
  'timestamp',
  'bestBid',
  'bestAsk',
  'midPrice',
  'spread',
  'spreadBps',
  'bidDepth',
  'askDepth',
  'levels',
  'latencyMs',
  'error',
] as const;

function cell(value: string | number): string {
  let text = String(value);
  // Prevent spreadsheet applications from interpreting error text as a formula.
  if (typeof value === 'string' && /^[=+@\t\r\n-]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export const SPREADS_CSV_HEADER = COLUMNS.join(',');

/**
 * Serialises one row per pair and exchange. Failed exchanges are included
 * with empty market data and an error message.
 */
export function formatSpreadsCsv(
  summaries: readonly CrossExchangeSummary[],
  options: { header?: boolean } = {},
): string {
  const rows: string[] = options.header === false ? [] : [SPREADS_CSV_HEADER];
  for (const summary of summaries) {
    for (const s of summary.snapshots) {
      rows.push([
        summary.fetchedAt,
        summary.base,
        summary.quote,
        s.exchange,
        s.symbol,
        new Date(s.timestamp).toISOString(),
        s.bestBid,
        s.bestAsk,
        s.midPrice,
        s.spreadUsd,
        s.spreadBps,
        s.topDepthBidUsd,
        s.topDepthAskUsd,
        s.levels,
        s.latencyMs,
        '',
      ].map(cell).join(','));
    }
    for (const err of summary.errors) {
      const values: (string | number)[] = [summary.fetchedAt, summary.base, summary.quote, err.exchange];
      while (values.length < COLUMNS.length - 1) values.push('');
      values.push(err.error);
      rows.push(values.map(cell).join(','));
    }
  }
  return rows.length > 0 ? rows.join('\n') : '';
}
