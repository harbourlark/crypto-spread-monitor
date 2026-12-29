import { computeVenueSpreadStats, type VenueSpreadStats } from './analytics.js';
import { fetchNormalisedSpreads } from './spreads.js';
import type { CrossExchangeSummary, ExchangeId, FetchRequestOptions } from './types.js';
import {
  ValidationError,
  normaliseQuote,
  validateDepth,
  validateExchanges,
  validateSignal,
  validateTimeoutMs,
} from './validation.js';

export const MAX_WATCHLIST_PAIRS = 20;
export const DEFAULT_WATCHLIST_CONCURRENCY = 2;
export const MAX_WATCHLIST_CONCURRENCY = 5;
export const WATCHLIST_SORTS = ['input', 'dispersion', 'spread'] as const;
export type WatchlistSort = (typeof WATCHLIST_SORTS)[number];

export interface WatchlistPair {
  base: string;
  quote: string;
}

export interface FetchWatchlistOptions extends FetchRequestOptions {
  /** Base assets (BTC) or explicit pairs (ETH/USDC). Up to 20 entries. */
  pairs: readonly string[];
  /** Quote asset used for entries that name only a base asset (default USDT). */
  quote?: string;
  depth?: number;
  exchanges?: readonly ExchangeId[];
  /**
   * Number of pairs fetched at the same time (1 to 5, default 2).
   * Each pair queries every selected exchange in parallel.
   */
  concurrency?: number;
  sort?: WatchlistSort;
}

export interface WatchlistEntry extends CrossExchangeSummary {
  /** Pair in BASE/QUOTE form. */
  pair: string;
  stats: VenueSpreadStats;
}

export interface SpreadWatchlist {
  fetchedAt: string;
  pairs: WatchlistEntry[];
}

/** Parses a literal base asset (BTC, FDUSD) or an explicit pair (ETH/USDC, SOL-USDT, BTC_EUR). */
export function parseWatchlistPair(value: string, defaultQuote?: string): WatchlistPair {
  const fallback = normaliseQuote(defaultQuote);
  const parts = typeof value === 'string' ? value.trim().toUpperCase().split(/[-/_]/) : [];
  if (
    parts.length < 1 ||
    parts.length > 2 ||
    parts.some((part) => !/^[A-Z0-9]{2,15}$/.test(part))
  ) {
    throw new ValidationError(`Invalid watchlist pair "${String(value)}". Use a pair such as BTC or ETH/USDC.`);
  }
  const base = parts[0];
  const quote = parts[1] === undefined || parts[1] === 'PERP' ? fallback : normaliseQuote(parts[1]);
  if (base === quote) {
    throw new ValidationError(`Invalid watchlist pair "${value}". Base and quote assets must differ.`);
  }
  return { base, quote };
}

export function parseWatchlist(value: string): string[] {
  const parts = value.split(',').map((part) => part.trim());
  if (parts.some((part) => part.length === 0)) {
    throw new ValidationError(
      `Invalid watchlist "${value}". Use a comma-separated list such as BTC,ETH/USDC,SOL.`,
    );
  }
  return parts;
}

function validateInteger(
  value: unknown,
  fallback: number,
  max: number,
  label: string,
): number {
  const n = value === undefined ? fallback : typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > max) {
    throw new ValidationError(`Invalid ${label} "${String(value)}". Must be a whole number between 1 and ${max}.`);
  }
  return n;
}

export function validateWatchlistConcurrency(value?: unknown): number {
  return validateInteger(value, DEFAULT_WATCHLIST_CONCURRENCY, MAX_WATCHLIST_CONCURRENCY, 'concurrency');
}

export function validateWatchlistSort(value: unknown = 'input'): WatchlistSort {
  const found = WATCHLIST_SORTS.find((sort) => sort === value);
  if (!found) {
    throw new ValidationError(`Invalid sort "${String(value)}". Use input, dispersion, or spread.`);
  }
  return found;
}

/** Validates every pair before any request is made and removes normalised duplicates. */
export function normaliseWatchlist(pairs: readonly string[], quote?: string): WatchlistPair[] {
  if (!Array.isArray(pairs) || pairs.length === 0) {
    throw new ValidationError('Invalid watchlist: provide at least one pair, such as BTC or ETH/USDC.');
  }
  if (pairs.length > MAX_WATCHLIST_PAIRS) {
    throw new ValidationError(`Invalid watchlist: at most ${MAX_WATCHLIST_PAIRS} pairs are supported.`);
  }
  const defaultQuote = normaliseQuote(quote);
  const unique = new Map<string, WatchlistPair>();
  for (const entry of pairs) {
    const pair = parseWatchlistPair(entry, defaultQuote);
    unique.set(`${pair.base}/${pair.quote}`, pair);
  }
  return [...unique.values()];
}

function sortEntries(entries: WatchlistEntry[], sort: WatchlistSort): WatchlistEntry[] {
  if (sort === 'input') return entries;
  const metric = (entry: WatchlistEntry): number | null => {
    if (sort === 'dispersion') return entry.snapshots.length > 1 ? entry.stats.dispersionBps : null;
    return entry.snapshots.length > 0
      ? entry.snapshots.reduce((min, s) => Math.min(min, s.spreadBps), Infinity)
      : null;
  };
  return entries.sort((a, b) => {
    const left = metric(a);
    const right = metric(b);
    if (left === null) return right === null ? 0 : 1;
    if (right === null) return -1;
    return sort === 'dispersion' ? right - left : left - right;
  });
}

/**
 * Fetches cross-exchange spreads for several pairs with bounded concurrency.
 * Defaults to every exchange supported by the 10 active Siebly SDKs.
 * Aborting marks unfinished and unstarted pairs as aborted and returns the
 * data already collected.
 */
export async function fetchSpreadWatchlist(options: FetchWatchlistOptions): Promise<SpreadWatchlist> {
  const pairs = normaliseWatchlist(options.pairs, options.quote);
  const depth = validateDepth(options.depth);
  const exchanges = validateExchanges(options.exchanges);
  const timeoutMs = validateTimeoutMs(options.timeoutMs);
  const signal = validateSignal(options.signal);
  const concurrency = validateWatchlistConcurrency(options.concurrency);
  const sort = validateWatchlistSort(options.sort);

  const results: WatchlistEntry[] = new Array<WatchlistEntry>(pairs.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < pairs.length) {
      const index = next;
      next += 1;
      const { base, quote } = pairs[index];
      const summary: CrossExchangeSummary = signal?.aborted
        ? {
            base,
            quote,
            fetchedAt: new Date().toISOString(),
            snapshots: [],
            errors: exchanges.map((exchange) => ({
              exchange,
              error: `${exchange} orderbook request aborted`,
            })),
          }
        : await fetchNormalisedSpreads({ base, quote, depth, exchanges, timeoutMs, signal });
      results[index] = {
        ...summary,
        pair: `${base}/${quote}`,
        stats: computeVenueSpreadStats(summary.snapshots),
      };
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, pairs.length) }, () => worker()));
  return { fetchedAt: new Date().toISOString(), pairs: sortEntries(results, sort) };
}

function price(value: number): string {
  if (value > 0 && value < 0.01) return String(Number(value.toPrecision(4)));
  if (value >= 1_000) return value.toFixed(2);
  if (value >= 1) return value.toFixed(4);
  return String(Number(value.toPrecision(4)));
}

function bps(value: number | null): string {
  return value === null ? 'n/a' : value.toFixed(2);
}

/** Formats a watchlist as one summary row per pair, followed by any exchange errors. */
export function formatWatchlist(watchlist: SpreadWatchlist): string {
  const rows: string[][] = [[
    'PAIR', 'VENUES', 'MEDIAN MID', 'TIGHTEST SPREAD (bps)', 'TIGHTEST VENUE', 'DISPERSION (bps)',
  ]];
  for (const entry of watchlist.pairs) {
    const venueCount = entry.snapshots.length;
    const total = venueCount + entry.errors.length;
    rows.push([
      entry.pair,
      `${venueCount}/${total}`,
      entry.stats.medianMidPrice === null ? 'n/a' : price(entry.stats.medianMidPrice),
      bps(venueCount > 0 ? entry.snapshots.reduce((min, s) => Math.min(min, s.spreadBps), Infinity) : null),
      entry.stats.tightestVenue ?? 'n/a',
      // A single venue cannot show cross-exchange price dispersion.
      bps(venueCount > 1 ? entry.stats.dispersionBps : null),
    ]);
  }
  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => row[col].length)));
  const lines = [
    `Cross-Exchange Spread Watchlist (${watchlist.fetchedAt})`,
    '',
    ...rows.map((row) => row.map((cell, col) => col === 0 || col === 4
      ? cell.padEnd(widths[col])
      : cell.padStart(widths[col])).join('  ').trimEnd()),
  ];
  const errors = watchlist.pairs.flatMap((entry) =>
    entry.errors.map((err) => `  - ${entry.pair} ${err.exchange}: ${err.error}`));
  if (errors.length > 0) lines.push('', 'Errors:', ...errors);
  return lines.join('\n');
}
