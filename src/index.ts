import { fetchExchangeBook, withTimeoutAndAbort } from './exchanges.js';
import {
  type BookSnapshot,
  type CrossExchangeSummary,
  type ExchangeError,
  type FetchSpreadOptions,
} from './types.js';
import {
  normaliseBase,
  normaliseQuote,
  validateDepth,
  validateExchanges,
  validateSignal,
  validateTimeoutMs,
} from './validation.js';

export { fetchExchangeBook, resetExchangeClients } from './exchanges.js';
export { formatTable } from './format.js';
export {
  computeCrossVenueQuotes,
  computeVenueSpreadStats,
  rankVenuesByLiquidity,
  summariseMultiSnapshotHistory,
  type CrossVenueQuoteAnalysis,
  type CrossVenueQuoteOptions,
  type ExchangeHistoryStats,
  type PairwiseVenueDelta,
  type RankedVenue,
  type SpreadHistorySummary,
  type VenueSpreadStats,
} from './analytics.js';
export {
  ALL_EXCHANGES,
  type BookSnapshot,
  type CrossExchangeSummary,
  type ExchangeError,
  type ExchangeId,
  type FetchRequestOptions,
  type FetchSpreadOptions,
  type PriceLevel,
} from './types.js';
export {
  DEFAULT_DEPTH,
  DEFAULT_TIMEOUT_MS,
  MAX_DEPTH,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  ValidationError,
  isExchangeId,
  normaliseBase,
  normaliseQuote,
  parseExchangeList,
  validateDepth,
  validateExchanges,
  validateTimeoutMs,
} from './validation.js';

function describeError(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/**
 * Fetches top-of-book snapshots from the selected exchanges in parallel and
 * summarises per-venue spreads plus the cross-venue top-of-book delta.
 *
 * Throws a ValidationError for invalid inputs. Per-exchange failures (including
 * timeouts and aborts) are collected in `errors` rather than thrown.
 */
export async function fetchCrossExchangeSpreads(options: FetchSpreadOptions): Promise<CrossExchangeSummary> {
  const base = normaliseBase(options.base);
  const quote = normaliseQuote(options.quote);
  const depth = validateDepth(options.depth);
  const exchanges = validateExchanges(options.exchanges);
  const timeoutMs = validateTimeoutMs(options.timeoutMs);
  const signal = validateSignal(options.signal);

  const settled = await Promise.allSettled(
    exchanges.map((exchange) =>
      withTimeoutAndAbort(
        fetchExchangeBook(exchange, base, quote, depth),
        timeoutMs,
        `${exchange} orderbook request`,
        signal,
      ),
    ),
  );

  const snapshots: BookSnapshot[] = [];
  const errors: ExchangeError[] = [];

  settled.forEach((outcome, i) => {
    if (outcome.status === 'fulfilled') {
      snapshots.push(outcome.value);
    } else {
      errors.push({ exchange: exchanges[i], error: describeError(outcome.reason) });
    }
  });

  snapshots.sort((a, b) => a.spreadBps - b.spreadBps);

  let cheapestAsk: BookSnapshot | undefined;
  let highestBid: BookSnapshot | undefined;
  for (const s of snapshots) {
    if (!cheapestAsk || s.bestAsk < cheapestAsk.bestAsk) cheapestAsk = s;
    if (!highestBid || s.bestBid > highestBid.bestBid) highestBid = s;
  }

  let crossSpreadUsd: number | undefined;
  let crossSpreadBps: number | undefined;
  if (cheapestAsk && highestBid) {
    crossSpreadUsd = highestBid.bestBid - cheapestAsk.bestAsk;
    crossSpreadBps = cheapestAsk.bestAsk > 0 ? (crossSpreadUsd / cheapestAsk.bestAsk) * 10_000 : 0;
  }

  return {
    base,
    quote,
    fetchedAt: new Date().toISOString(),
    snapshots,
    errors,
    cheapestAsk,
    highestBid,
    crossSpreadUsd,
    crossSpreadBps,
  };
}
